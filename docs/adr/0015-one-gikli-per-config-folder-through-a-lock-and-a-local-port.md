# One gikli per config folder, through a lock in it and a local port

Two gikli on the same config folder both write its settings and Projects, and the one that writes last decides what gikli remembers, such as the Project tabs it reopens at startup (#218). So at most one gikli runs per config folder: the one `GIKLI_CONFIG_FOLDER` names, or else the app's own (#222). A later launch on the same one hands its folder to the running gikli, which opens it in a tab, and exits without opening a window.

The first gikli on a config folder holds the operating system's lock on `instance.lock` in that folder (`File::try_lock`), for as long as its process lives. It listens on a port of 127.0.0.1 that it chooses, and writes the port, with a token nobody can guess, to `instance.json` beside the lock, readable only by its user. A later launch that finds the lock held reads that file, connects, and sends the token and its folder; the running gikli answers once it has taken the folder, and the launch exits. The config folder is resolved before Tauri builds the app, so a later launch exits before any window opens. This is the shape the core's prompts already take, where askpass reaches gikli on a local port with a token.

## Considered Options

- **`tauri-plugin-single-instance`**: it locks on the app identifier (`dev.gikli.app`), not on the config folder, so it allows one gikli per user whatever folder it keeps its settings in. The smoke test runs gikli with its own `GIKLI_CONFIG_FOLDER` in a sandbox, and it would then hand its folder to the developer's own gikli and exit, instead of running beside it. The screenshots, which launch gikli once per settings folder, would do the same.
- **A lock file whose contents name the running process (a PID file)**: a gikli that crashed leaves it behind, and telling a stale file from a live gikli means checking whether the process still runs, and whether it is still gikli, on each platform. The operating system's lock goes with its process, however the process ended.
- **A named pipe on Windows and a Unix domain socket elsewhere**: no port is open at all, but it is two transports to write and test, and the standard library has no named pipes. The token keeps other programs from handing folders over through the port, and the file that holds it is the user's alone.

## Consequences

- A crashed gikli never blocks the next launch: its lock went with it, and the address it left is one no gikli answers at, so the launch takes the lock and starts as the first.
- A launch waits up to 10 s for the running gikli to take its folder, trying again while the gikli that holds the lock does not listen yet, or refuses the handover as its window closes. Past that it exits and says why: on its error output, or, where the Windows release build has none, on the console of the process that launched it, and in a dialog when that one has no console either (#406).
- Two launches at the same moment end with one gikli: one takes the lock, and the other hands its folder to it.
- The askpass processes git and ssh start are answered before the lock is looked at, so they never count as a later launch.
- Launches on different config folders never meet, so the smoke test and the screenshots run beside the developer's own gikli.
- Only the first folder of a launch goes over, and macOS's own ways to open a folder in a running app (the dock, Open With, `open -a`) are not covered: they would need the app's open-file events, not this.
