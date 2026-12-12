//! One gikli per config folder.
//!
//! The first gikli on a config folder holds a lock on `instance.lock` in it, and listens on a port
//! of this machine that it writes, with a token, to `instance.json` beside the lock. A later launch
//! on the same config folder finds the lock held, and hands its folder over through that port
//! instead of opening a window. The lock is the operating system's, so it goes with the process
//! that held it, however it ended: a gikli that crashed leaves no lock behind, only an address no
//! gikli answers at, and the next launch takes the lock over. Launches on other config folders
//! never meet, as each looks only in its own.

use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

/// The file whose lock the one gikli on a config folder holds.
const LOCK_FILE: &str = "instance.lock";
/// The file where the one gikli on a config folder says where it listens.
const ADDRESS_FILE: &str = "instance.json";
/// How long a launch waits before it looks again for the gikli that holds the lock, as one that
/// has just taken it may not listen yet.
const RETRY: Duration = Duration::from_millis(50);
/// How long the one gikli waits for a connection to send its handover.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);
/// The longest handover the one gikli reads.
const REQUEST_LIMIT: u64 = 64 * 1024;
/// What the one gikli answers once it took a handover.
const TAKEN: &str = "ok";

/// What a launch of gikli is, next to the other gikli on its config folder.
pub enum Launch {
    /// The one gikli on the config folder, which takes the handovers of later launches.
    First(Instance),
    /// Another gikli runs on the config folder, and took the launch's folder.
    HandedOver,
}

/// Why a launch is neither the one gikli on its config folder nor handed over.
#[derive(Debug)]
pub enum ClaimError {
    /// The launch cannot tell whether another gikli runs on the config folder, as the lock or the
    /// address cannot be made.
    Unchecked(io::Error),
    /// Another gikli runs on the config folder and did not take the launch's folder in time.
    NotHandedOver(io::Error),
    /// Another gikli runs on the config folder, and the launch's folder cannot go to it, as its
    /// path is not valid Unicode.
    FolderNotUnicode,
}

/// Where the one gikli on a config folder listens, as `instance.json` holds it.
#[derive(Serialize, Deserialize)]
struct Address {
    port: u16,
    token: String,
}

/// What a later launch hands over: its folder, if it was given one.
#[derive(Serialize, Deserialize)]
struct Handover {
    token: String,
    folder: Option<String>,
}

/// The one gikli on a config folder: it holds the lock as long as it lives.
pub struct Instance {
    _lock: File,
    listener: TcpListener,
    token: String,
}

impl Instance {
    /// Takes the handovers of later launches on its own thread, for as long as the process runs,
    /// and gives each one's folder to `handover`. A later launch waits until `handover` returns,
    /// and when it returns false, as while the window closes, gets no answer: it tries again, and
    /// takes the lock itself once this gikli has ended.
    pub fn serve(self, handover: impl Fn(Option<PathBuf>) -> bool + Send + 'static) {
        thread::spawn(move || {
            // The whole instance, the lock with it, moves to the thread: the closure would
            // otherwise take only the fields it uses, and drop the lock as `serve` returns.
            let instance = self;
            for stream in instance.listener.incoming() {
                let Ok(stream) = stream else { continue };
                if let Some(request) = read_handover(&stream, &instance.token)
                    && handover(request.folder.map(PathBuf::from))
                {
                    let _ = (&stream).write_all(format!("{TAKEN}\n").as_bytes());
                }
            }
        });
    }

    /// Starts listening, as the gikli that holds `lock` on `config_folder`.
    fn start(lock: File, config_folder: &Path) -> io::Result<Self> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        let token = new_token()?;
        let address = Address {
            port: listener.local_addr()?.port(),
            token: token.clone(),
        };
        let written = config_folder.join(format!("{ADDRESS_FILE}.{}", std::process::id()));
        write_private(&written, &serde_json::to_vec(&address)?)?;
        // Renamed into place, so that a later launch reads either the old address or the new one.
        fs::rename(&written, config_folder.join(ADDRESS_FILE))?;
        Ok(Self {
            _lock: lock,
            listener,
            token,
        })
    }
}

/// Claims `config_folder` for this launch: it becomes the one gikli on it, or else hands `folder`
/// over to the gikli that is, waiting up to `wait` for that gikli to take it.
pub fn claim(
    config_folder: &Path,
    folder: Option<&Path>,
    wait: Duration,
) -> Result<Launch, ClaimError> {
    fs::create_dir_all(config_folder).map_err(ClaimError::Unchecked)?;
    let lock = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(false)
        .open(config_folder.join(LOCK_FILE))
        .map_err(ClaimError::Unchecked)?;
    let deadline = Instant::now() + wait;
    loop {
        match lock.try_lock() {
            Ok(()) => {
                return Instance::start(lock, config_folder)
                    .map(Launch::First)
                    .map_err(ClaimError::Unchecked);
            }
            Err(TryLockError::Error(error)) => return Err(ClaimError::Unchecked(error)),
            Err(TryLockError::WouldBlock) => {}
        }
        // Only a folder that goes to another gikli needs a path it can send.
        let folder = match folder.map(Path::to_str) {
            None => None,
            Some(Some(folder)) => Some(folder.to_owned()),
            Some(None) => return Err(ClaimError::FolderNotUnicode),
        };
        // The gikli that holds the lock may have just taken it and not listen yet, or be closing:
        // the launch looks again until it can hand over, or take the lock itself.
        let error = match hand_over(config_folder, folder, deadline) {
            Ok(()) => return Ok(Launch::HandedOver),
            Err(error) => error,
        };
        if Instant::now() >= deadline {
            return Err(ClaimError::NotHandedOver(error));
        }
        thread::sleep(RETRY);
    }
}

/// Hands `folder` over to the gikli whose address `config_folder` holds, by `deadline`.
fn hand_over(config_folder: &Path, folder: Option<String>, deadline: Instant) -> io::Result<()> {
    let address: Address = serde_json::from_slice(&fs::read(config_folder.join(ADDRESS_FILE))?)?;
    let left = || {
        deadline
            .saturating_duration_since(Instant::now())
            .max(Duration::from_millis(1))
    };
    let stream = TcpStream::connect_timeout(
        &SocketAddr::from((Ipv4Addr::LOCALHOST, address.port)),
        left(),
    )?;
    stream.set_write_timeout(Some(left()))?;
    let mut request = serde_json::to_string(&Handover {
        token: address.token,
        folder,
    })?;
    request.push('\n');
    (&stream).write_all(request.as_bytes())?;
    stream.set_read_timeout(Some(left()))?;
    let mut answer = String::new();
    BufReader::new((&stream).take(TAKEN.len() as u64 + 1)).read_line(&mut answer)?;
    if answer.trim_end() == TAKEN {
        Ok(())
    } else {
        Err(io::Error::other("it closed the connection"))
    }
}

/// Writes `contents` to the new file `path`, which only this user can read: the address it holds
/// lets whoever reads it hand folders over.
fn write_private(path: &Path, contents: &[u8]) -> io::Result<()> {
    // A file left by a process of the same id that ended would keep its permissions.
    let _ = fs::remove_file(path);
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(path)?.write_all(contents)
}

/// The handover on the connection `stream`, when it comes from a launch on the same config folder.
fn read_handover(stream: &TcpStream, token: &str) -> Option<Handover> {
    stream.set_read_timeout(Some(REQUEST_TIMEOUT)).ok()?;
    let mut line = String::new();
    BufReader::new(stream.take(REQUEST_LIMIT))
        .read_line(&mut line)
        .ok()?;
    let handover: Handover = serde_json::from_str(&line).ok()?;
    (handover.token == token).then_some(handover)
}

/// A token nobody can guess.
fn new_token() -> io::Result<String> {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).map_err(io::Error::other)?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::sync::{Arc, Barrier, mpsc};
    use std::thread;
    use std::time::{Duration, Instant};

    use super::{ClaimError, Instance, Launch, claim};

    const WAIT: Duration = Duration::from_secs(10);

    fn first(config_folder: &Path) -> Instance {
        match claim(config_folder, None, WAIT).expect("claim") {
            Launch::First(instance) => instance,
            Launch::HandedOver => panic!("the launch handed over, with no gikli running"),
        }
    }

    /// Serves `instance`, and gives the folders handed over to it.
    fn serve(instance: Instance) -> mpsc::Receiver<Option<PathBuf>> {
        let (sender, handed) = mpsc::channel();
        instance.serve(move |folder| sender.send(folder).is_ok());
        handed
    }

    #[test]
    fn a_launch_on_the_config_folder_of_a_running_gikli_hands_its_folder_over() {
        let config = tempfile::tempdir().expect("config folder");
        let handed = serve(first(config.path()));
        let folder = Path::new("C:/some/project");

        let launch = claim(config.path(), Some(folder), WAIT).expect("claim");

        assert!(matches!(launch, Launch::HandedOver));
        assert_eq!(handed.recv_timeout(WAIT), Ok(Some(folder.to_path_buf())));
    }

    #[test]
    fn a_launch_with_no_folder_hands_over_none() {
        let config = tempfile::tempdir().expect("config folder");
        let handed = serve(first(config.path()));

        let launch = claim(config.path(), None, WAIT).expect("claim");

        assert!(matches!(launch, Launch::HandedOver));
        assert_eq!(handed.recv_timeout(WAIT), Ok(None));
    }

    #[test]
    fn launches_on_different_config_folders_do_not_see_each_other() {
        let one = tempfile::tempdir().expect("config folder");
        let other = tempfile::tempdir().expect("config folder");
        let handed = serve(first(one.path()));

        let launch = claim(other.path(), Some(Path::new("C:/some/project")), WAIT).expect("claim");

        assert!(matches!(launch, Launch::First(_)));
        assert_eq!(
            handed.recv_timeout(Duration::from_millis(200)),
            Err(mpsc::RecvTimeoutError::Timeout)
        );
    }

    #[test]
    fn a_launch_after_a_gikli_that_ended_without_closing_is_the_first() {
        let config = tempfile::tempdir().expect("config folder");
        // As when its process is killed: the lock goes, and the address it wrote stays.
        drop(first(config.path()));

        let launch = claim(config.path(), Some(Path::new("C:/some/project")), WAIT).expect("claim");

        assert!(matches!(launch, Launch::First(_)));
    }

    #[test]
    fn a_launch_gives_up_on_a_gikli_that_does_not_answer() {
        let config = tempfile::tempdir().expect("config folder");
        // Holds the lock and listens, but never takes a handover.
        let _hung = first(config.path());
        let wait = Duration::from_millis(500);
        let started = Instant::now();

        let launch = claim(config.path(), Some(Path::new("C:/some/project")), wait);

        assert!(matches!(launch, Err(ClaimError::NotHandedOver(_))));
        assert!(
            started.elapsed() < wait + Duration::from_secs(2),
            "it waited {:?}",
            started.elapsed()
        );
    }

    #[test]
    fn a_launch_does_not_hand_over_to_a_gikli_that_refuses_it() {
        let config = tempfile::tempdir().expect("config folder");
        // As a gikli whose window is closing does.
        first(config.path()).serve(|_| false);

        let launch = claim(
            config.path(),
            Some(Path::new("C:/some/project")),
            Duration::from_millis(500),
        );

        assert!(matches!(launch, Err(ClaimError::NotHandedOver(_))));
    }

    #[test]
    fn a_launch_whose_folder_is_not_unicode_is_the_first_with_no_gikli_running() {
        let config = tempfile::tempdir().expect("config folder");

        let launch = claim(config.path(), Some(&not_unicode()), WAIT).expect("claim");

        assert!(matches!(launch, Launch::First(_)));
    }

    #[test]
    fn a_launch_whose_folder_is_not_unicode_cannot_hand_it_over() {
        let config = tempfile::tempdir().expect("config folder");
        let handed = serve(first(config.path()));

        let launch = claim(config.path(), Some(&not_unicode()), WAIT);

        assert!(matches!(launch, Err(ClaimError::FolderNotUnicode)));
        assert_eq!(
            handed.recv_timeout(Duration::from_millis(200)),
            Err(mpsc::RecvTimeoutError::Timeout)
        );
    }

    /// A folder whose path is not valid Unicode, as a file system can hold.
    fn not_unicode() -> PathBuf {
        #[cfg(windows)]
        let name = {
            use std::os::windows::ffi::OsStringExt;
            std::ffi::OsString::from_wide(&[0x0063, 0xD800])
        };
        #[cfg(unix)]
        let name = {
            use std::os::unix::ffi::OsStringExt;
            std::ffi::OsString::from_vec(vec![b'c', 0xE9])
        };
        std::env::temp_dir().join(name)
    }

    #[test]
    fn launches_at_the_same_moment_end_with_one_gikli() {
        const LAUNCHES: usize = 8;
        let config = tempfile::tempdir().expect("config folder");
        let (sender, handed) = mpsc::channel();
        let together = Arc::new(Barrier::new(LAUNCHES));
        let launches: Vec<_> = (0..LAUNCHES)
            .map(|launch| {
                let config = config.path().to_path_buf();
                let sender = sender.clone();
                let together = Arc::clone(&together);
                thread::spawn(move || {
                    let folder = PathBuf::from(format!("C:/project {launch}"));
                    together.wait();
                    match claim(&config, Some(&folder), WAIT).expect("claim") {
                        Launch::First(instance) => {
                            instance.serve(move |folder| sender.send(folder).is_ok());
                            true
                        }
                        Launch::HandedOver => false,
                    }
                })
            })
            .collect();

        let firsts = launches
            .into_iter()
            .map(|launch| launch.join().expect("launch"))
            .filter(|first| *first)
            .count();

        assert_eq!(firsts, 1);
        let handed_over: Vec<_> = (1..LAUNCHES).map(|_| handed.recv_timeout(WAIT)).collect();
        assert!(
            handed_over
                .iter()
                .all(|folder| matches!(folder, Ok(Some(_)))),
            "{handed_over:?}"
        );
    }
}
