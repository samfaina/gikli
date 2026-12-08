//! Signing commits as the user configured it: a signing program that fails gets a message of its
//! own, with what the program wrote, whichever format the user signs with.

use std::path::Path;

use gikli_acceptance::{Sandbox, TestRepository, WslRepository, as_git_writes_it, opened, paths};
use gikli_core::{
    ExplainedMessage, Explanation, Failure, Gikli, NextStep, OperationAction, OperationKind,
    Repository,
};

/// A repository with one commit that holds `a.txt`, and a change to it.
fn repository_with_a_change(sandbox: &Sandbox) -> TestRepository {
    let repository = sandbox.repository("app");
    repository.write("a.txt", "a\n");
    repository.commit_all("Initial commit");
    repository.write("a.txt", "a changed\n");
    repository
}

/// What gpg writes when it has no secret key for the key it is asked to sign with: its status lines
/// on the descriptor git gives it, which is the error output, and its own sentence.
const NO_SECRET_KEY: &str = "echo '[GNUPG:] KEY_CONSIDERED 0123456789ABCDEF 2' >&2\n\
                             echo 'gpg: signing failed: No secret key' >&2\n\
                             exit 2";

/// Makes every commit signed in the OpenPGP format, by `script` in place of gpg.
fn sign_with_openpgp_program(sandbox: &Sandbox, script: &str) {
    let program = sandbox.root().join("gpg-stand-in");
    sandbox.write_script(&program, script);
    sandbox.configure(&format!(
        "[commit]\n\tgpgSign = true\n[user]\n\tsigningKey = 0123456789ABCDEF\n[gpg]\n\tprogram = {}\n",
        as_git_writes_it(&program)
    ));
}

/// What the signing failure `result` explains shows of the run. It must be explained as one, with
/// its next step and no action.
fn explained_signing_output<T: std::fmt::Debug>(result: Result<T, Failure>) -> String {
    let Err(Failure::Explained {
        explanation:
            Explanation {
                message: ExplainedMessage::SigningFailed { output },
                next_step,
                actions,
            },
    }) = result
    else {
        panic!("the signing failure is explained: {result:?}");
    };
    assert_eq!(next_step, NextStep::CheckSigning);
    assert_eq!(actions, vec![]);
    output
}

/// Checks `output`, what a run in which the OpenPGP program `NO_SECRET_KEY` failed shows: the
/// program's words on a git that `shows_what_the_program_wrote`, git's own lines on one that does
/// not, and never the program's status lines.
fn assert_shows_what_the_openpgp_program_wrote(output: &str, shows_what_the_program_wrote: bool) {
    if shows_what_the_program_wrote {
        assert!(
            output.contains("gpg: signing failed: No secret key"),
            "{output}"
        );
    } else {
        assert!(!output.trim().is_empty(), "git's own lines are shown");
    }
    assert!(!output.contains("[GNUPG:]"), "{output}");
}

/// git before 2.40 discards what the signing program wrote, so there the failure is explained with
/// git's own lines. git for Windows before 2.47 gives the program `-bsau` without `--status-fd=2`,
/// and its run is a signing failure all the same.
#[test]
fn a_commit_the_openpgp_program_cannot_sign_shows_what_the_program_wrote() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_change(&sandbox);
    sign_with_openpgp_program(&sandbox, NO_SECRET_KEY);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let result = gikli.commit_files(&root.root, &root, &paths(&["a.txt"]), "Change a");

    let output = explained_signing_output(result);
    assert_shows_what_the_openpgp_program_wrote(
        &output,
        sandbox.git_shows_what_the_signing_program_wrote(),
    );
    assert_eq!(repository.commit_count(), "1\n");
    assert_eq!(repository.status_by_git(), vec![" M a.txt"]);
}

#[test]
fn a_commit_signed_with_an_ssh_key_that_cannot_be_loaded_shows_what_ssh_keygen_wrote() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_change(&sandbox);
    sandbox.sign_commits_with_ssh_key(&sandbox.root().join("missing-signing-key"));
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let result = gikli.commit_files(&root.root, &root, &paths(&["a.txt"]), "Change a");

    let output = explained_signing_output(result);
    assert!(output.contains("missing-signing-key"), "{output}");
    assert_eq!(repository.commit_count(), "1\n");
}

/// The git inside WSL forwards only some of its trace, and the start of the signing program has to
/// be part of it. git inside WSL before 2.40 discards what the signing program wrote, as any git
/// before 2.40 does.
#[test]
fn a_commit_inside_wsl_the_openpgp_program_cannot_sign_shows_what_the_program_wrote() {
    let Some(repository) = WslRepository::create() else {
        eprintln!("skipped: needs WSL with git");
        return;
    };
    let program = repository.linux_path_beside("gpg-stand-in");
    repository.write_script(&program, NO_SECRET_KEY);
    for (name, value) in [
        ("user.name", "Signer"),
        ("user.email", "signer@example.com"),
        ("commit.gpgSign", "true"),
        ("user.signingKey", "0123456789ABCDEF"),
        ("gpg.program", &program),
    ] {
        repository.git(&["config", name, value]);
    }
    repository.write("a.txt", "a\n");
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let project = gikli
        .open_project(&repository.root())
        .expect("open project");

    let result = gikli.commit_files(
        &project.folder,
        &project.repositories[0],
        &paths(&["a.txt"]),
        "Add a",
    );

    let output = explained_signing_output(result);
    assert_shows_what_the_openpgp_program_wrote(
        &output,
        repository.git_shows_what_the_signing_program_wrote(),
    );
}

/// A pre-commit hook fails before git starts the signing program, and no hook of a commit that
/// runs after signing can fail it, so this is the case a user with signing configured meets.
#[test]
fn a_commit_whose_hook_fails_with_signing_configured_is_explained_as_the_failed_hook() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_change(&sandbox);
    sign_with_openpgp_program(&sandbox, NO_SECRET_KEY);
    sandbox.hook("pre-commit", "echo 'Lint found 2 problems' >&2\nexit 1");
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let result = gikli.commit_files(&root.root, &root, &paths(&["a.txt"]), "Change a");

    let Err(Failure::Explained { explanation }) = result else {
        panic!("the hook's failure is explained: {result:?}");
    };
    assert_eq!(
        explanation.message,
        ExplainedMessage::HookFailed {
            hook: "pre-commit".to_owned(),
            output: "Lint found 2 problems\n".to_owned(),
        }
    );
    assert_eq!(explanation.next_step, NextStep::FixHook);
}

/// Makes every commit signed in the SSH format with a new key without a passphrase.
fn sign_with_a_new_ssh_key(sandbox: &Sandbox) {
    let key = sandbox.root().join("signing-key");
    sandbox.create_ssh_key(&key, "");
    sandbox.sign_commits_with_ssh_key(&key);
}

/// Locks the current branch of `repository`, as a git operation that holds it does, so a commit
/// fails after it was signed, in a way gikli does not explain.
fn lock_branch(repository: &TestRepository) {
    std::fs::write(repository.root().join(".git/refs/heads/main.lock"), "")
        .expect("lock the branch");
}

/// A signing program that signed, in a run that failed for another reason, says nothing about it.
#[test]
fn a_commit_that_was_signed_and_failed_after_keeps_its_own_failure() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_change(&sandbox);
    sign_with_a_new_ssh_key(&sandbox);
    lock_branch(&repository);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let result = gikli.commit_files(&root.root, &root, &paths(&["a.txt"]), "Change a");

    assert_eq!(
        result,
        Err(Failure::CommitFailed {
            folder: root.root.clone()
        })
    );
    let commit = gikli
        .operation_log()
        .into_iter()
        .find(|entry| entry.args.contains(&"commit".to_owned()))
        .expect("the commit is logged");
    assert!(commit.stderr.contains("main.lock"), "{}", commit.stderr);
}

#[test]
fn a_commit_without_signing_keeps_its_own_failure() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_change(&sandbox);
    lock_branch(&repository);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    let result = gikli.commit_files(&root.root, &root, &paths(&["a.txt"]), "Change a");

    assert_eq!(
        result,
        Err(Failure::CommitFailed {
            folder: root.root.clone()
        })
    );
}

#[test]
fn a_commit_signed_with_an_ssh_key_is_committed_signed() {
    let sandbox = Sandbox::new();
    let repository = repository_with_a_change(&sandbox);
    sign_with_a_new_ssh_key(&sandbox);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &repository);

    gikli
        .commit_files(&root.root, &root, &paths(&["a.txt"]), "Change a")
        .expect("commit, signed");

    let signed = repository.git(&["cat-file", "commit", "HEAD"]);
    assert!(signed.contains("BEGIN SSH SIGNATURE"), "{signed}");
}

/// A signing program that signs every commit as gpg does, for git: it writes the status line git
/// looks for once the signature is made, at the start of a line, and a signature, which git does
/// not check.
const SIGNS: &str = "cat >/dev/null\n\
                     echo >&2\n\
                     echo '[GNUPG:] SIG_CREATED D 22 8 00 1700000000 0123456789ABCDEF' >&2\n\
                     echo '-----BEGIN PGP SIGNATURE-----'\n\
                     echo\n\
                     echo 'c3RhbmQtaW4='\n\
                     echo '-----END PGP SIGNATURE-----'";

/// A signing program that signs every commit but the one whose message has the line `subject`, on
/// which it fails as [`NO_SECRET_KEY`] does.
fn signs_all_but(subject: &str) -> String {
    format!("if grep -qx '{subject}'; then\n{NO_SECRET_KEY}\nfi\n{SIGNS}")
}

/// A repository whose `main` holds `notes.txt`, and whose branch `other` went on with the commits
/// One and Two, which each add a file of their own, opened as a Project on `main`.
fn with_two_on_other(sandbox: &Sandbox, gikli: &Gikli) -> (TestRepository, Repository) {
    let work = sandbox.repository("work");
    work.write("notes.txt", "notes\n");
    work.commit_all("Base");
    work.git(&["switch", "--quiet", "--create", "other"]);
    for name in ["One", "Two"] {
        work.write(
            &format!("{}.txt", name.to_lowercase()),
            &format!("{name}\n"),
        );
        work.commit_all(name);
    }
    work.git(&["switch", "--quiet", "main"]);
    let root = opened(gikli, &work);
    (work, root)
}

/// The kind of the operation half done in `repository` of the Project at `project`, if any.
fn in_progress(gikli: &Gikli, project: &Path, repository: &Repository) -> Option<OperationKind> {
    gikli
        .operation_in_progress(project, repository)
        .expect("read the operation in progress")
        .map(|operation| operation.kind)
}

#[test]
fn a_cherry_pick_the_openpgp_program_cannot_sign_shows_what_the_program_wrote_and_is_in_progress() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_two_on_other(&sandbox, &gikli);
    sign_with_openpgp_program(&sandbox, NO_SECRET_KEY);

    let result = gikli.cherry_pick(work.root(), &root, &[work.commit_of("other~1")]);

    let output = explained_signing_output(result);
    assert_shows_what_the_openpgp_program_wrote(
        &output,
        sandbox.git_shows_what_the_signing_program_wrote(),
    );
    assert_eq!(
        in_progress(&gikli, work.root(), &root),
        Some(OperationKind::CherryPick)
    );
    assert_eq!(work.subjects(), vec!["Base"]);
}

#[test]
fn a_cherry_pick_whose_signing_fails_on_its_second_commit_keeps_the_first_and_is_in_progress() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_two_on_other(&sandbox, &gikli);
    sign_with_openpgp_program(&sandbox, &signs_all_but("Two"));
    let selected = [work.commit_of("other~1"), work.commit_of("other")];

    let result = gikli.cherry_pick(work.root(), &root, &selected);

    explained_signing_output(result);
    assert_eq!(
        in_progress(&gikli, work.root(), &root),
        Some(OperationKind::CherryPick)
    );
    assert_eq!(work.subjects(), vec!["One", "Base"]);
    let one = work.git(&["cat-file", "commit", "HEAD"]);
    assert!(one.contains("BEGIN PGP SIGNATURE"), "{one}");
}

/// [`with_two_on_other`], where `main` went on with a commit that changes `notes.txt`, and so
/// does One on `other`, so picking One and Two stops on a conflict at One.
fn with_one_in_conflict(sandbox: &Sandbox, gikli: &Gikli) -> (TestRepository, Repository) {
    let work = sandbox.repository("work");
    work.write("notes.txt", "notes\n");
    work.commit_all("Base");
    work.git(&["switch", "--quiet", "--create", "other"]);
    work.write("notes.txt", "theirs\n");
    work.commit_all("One");
    work.write("two.txt", "Two\n");
    work.commit_all("Two");
    work.git(&["switch", "--quiet", "main"]);
    work.write("notes.txt", "ours\n");
    work.commit_all("Ours");
    let root = opened(gikli, &work);
    (work, root)
}

#[test]
fn continuing_a_cherry_pick_whose_signing_fails_on_a_later_commit_is_explained_and_in_progress() {
    let sandbox = Sandbox::new();
    let gikli = sandbox.gikli();
    let (work, root) = with_one_in_conflict(&sandbox, &gikli);
    let selected = [work.commit_of("other~1"), work.commit_of("other")];
    gikli
        .cherry_pick(work.root(), &root, &selected)
        .expect("the cherry-pick stops on a conflict at One");
    work.write("notes.txt", "both\n");
    gikli
        .mark_resolved(work.root(), &root, &["notes.txt".to_owned()])
        .expect("mark notes.txt resolved");
    sign_with_openpgp_program(&sandbox, &signs_all_but("Two"));

    let result = gikli.take_operation_action(work.root(), &root, OperationAction::Continue);

    explained_signing_output(result);
    assert_eq!(
        in_progress(&gikli, work.root(), &root),
        Some(OperationKind::CherryPick)
    );
    assert_eq!(work.subjects(), vec!["One", "Ours", "Base"]);
}

#[test]
fn continuing_a_rebase_whose_signing_fails_on_a_later_commit_is_explained_and_in_progress() {
    let sandbox = Sandbox::new();
    let work = sandbox.repository("work");
    work.write("file.txt", "base\n");
    work.commit_all("Base");
    work.git(&["switch", "--quiet", "--create", "other"]);
    work.write("file.txt", "theirs\n");
    work.commit_all("Theirs");
    work.git(&["switch", "--quiet", "main"]);
    work.write("file.txt", "ours\n");
    work.commit_all("Ours");
    work.write("more.txt", "more\n");
    work.commit_all("More");
    // git keeps whether a rebase signs from its start.
    sign_with_openpgp_program(&sandbox, &signs_all_but("More"));
    assert!(!work.git_succeeds(&["rebase", "other"]));
    work.write("file.txt", "both\n");
    work.git(&["add", "file.txt"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);

    let result = gikli.take_operation_action(work.root(), &root, OperationAction::Continue);

    explained_signing_output(result);
    assert_eq!(
        in_progress(&gikli, work.root(), &root),
        Some(OperationKind::Rebase)
    );
    assert_eq!(work.subjects(), vec!["Ours", "Theirs", "Base"]);
}

#[test]
fn continuing_a_cherry_pick_once_signing_is_fixed_picks_it_and_the_commits_left_after_it() {
    let sandbox = Sandbox::new();
    // `main` of the remote is a protected branch, so Fix and More, which it holds, go in a run of
    // their own, and Feature in the one after it.
    let remote = sandbox.bare_remote("remote.git");
    let work = sandbox.clone_of(&remote, "work");
    work.git(&["switch", "--quiet", "--create", "main"]);
    for name in ["Base", "Fix", "More"] {
        work.write(&format!("{}.txt", name.to_lowercase()), "\n");
        work.commit_all(name);
    }
    work.git(&["push", "--quiet", "origin", "main"]);
    work.git(&["switch", "--quiet", "--create", "feature"]);
    work.write("feature.txt", "feature\n");
    work.commit_all("Feature");
    work.git(&["switch", "--quiet", "--create", "release", "main~2"]);
    let gikli = sandbox.gikli();
    let root = opened(&gikli, &work);
    sign_with_openpgp_program(&sandbox, &signs_all_but("More"));
    let selected = [
        work.commit_of("main~1"),
        work.commit_of("main"),
        work.commit_of("feature"),
    ];
    explained_signing_output(gikli.cherry_pick(work.root(), &root, &selected));
    sign_with_openpgp_program(&sandbox, SIGNS);

    let operation = gikli
        .take_operation_action(work.root(), &root, OperationAction::Continue)
        .expect("continue the cherry-pick");

    assert_eq!(operation, None, "the cherry-pick is over");
    assert_eq!(work.subjects(), vec!["Feature", "More", "Fix", "Base"]);
}
