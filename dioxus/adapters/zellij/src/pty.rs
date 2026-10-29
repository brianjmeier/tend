//! A zellij client attached to a session through a pseudo-terminal this adapter holds: what the
//! client draws is the pane's screen, the keys go to the client, and a size is set on the terminal
//! and announced to the client with `SIGWINCH`.

use std::ffi::OsStr;
use std::io;
use std::os::unix::ffi::OsStrExt;

use futures::stream;
use rustix::process::{Pid, Signal, kill_process};
use rustix::pty::{OpenptFlags, grantpt, openpt, ptsname, unlockpt};
use rustix::termios::{Winsize, tcsetwinsize};
use tend_terminal::{Attach, BoxFuture, Bytes, Keys, PaneFault, PaneId, Size};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::EXECUTABLE;

/// The size a client starts at, until the app gives it one.
const FIRST: Size = Size { cols: 80, rows: 24 };

fn winsize(size: Size) -> Winsize {
    Winsize { ws_row: size.rows, ws_col: size.cols, ws_xpixel: 0, ws_ypixel: 0 }
}

pub(crate) fn attach(env: &[(String, String)], pane: &PaneId) -> io::Result<Attach> {
    let terminal = openpt(OpenptFlags::RDWR | OpenptFlags::NOCTTY)?;
    grantpt(&terminal)?;
    unlockpt(&terminal)?;
    let name = ptsname(&terminal, Vec::new())?;
    let client_side = std::fs::OpenOptions::new().read(true).write(true).open(OsStr::from_bytes(name.as_bytes()))?;
    tcsetwinsize(&terminal, winsize(FIRST))?;
    let client = tokio::process::Command::new(EXECUTABLE)
        .args(["attach", pane.as_str()])
        .env_clear()
        .envs(env.iter().map(|(key, value)| (key.as_str(), value.as_str())))
        .env("TERM", "xterm-256color")
        .stdin(client_side.try_clone()?)
        .stdout(client_side.try_clone()?)
        .stderr(client_side)
        .kill_on_drop(true)
        .spawn()?;
    let pid = client.id().and_then(|id| i32::try_from(id).ok()).and_then(Pid::from_raw);
    let reading = tokio::fs::File::from_std(std::fs::File::from(terminal.try_clone()?));
    let screen = stream::unfold(reading, |mut reading| async move {
        let mut said = vec![0; 8192];
        match reading.read(&mut said).await {
            Ok(0) | Err(_) => None,
            Ok(read) => {
                said.truncate(read);
                Some((Bytes::from(said), reading))
            }
        }
    });
    let keys = Client { pane: pane.clone(), terminal: tokio::fs::File::from_std(std::fs::File::from(terminal)), pid, _client: client };
    Ok(Attach { screen: Box::pin(screen), keys: Box::new(keys) })
}

/// The attached client: dropping it ends the client, and with it the screen.
struct Client {
    pane: PaneId,
    terminal: tokio::fs::File,
    pid: Option<Pid>,
    _client: tokio::process::Child,
}

impl Keys for Client {
    fn send(&mut self, bytes: Bytes) -> BoxFuture<'_, Result<(), PaneFault>> {
        Box::pin(async move {
            let sent = self.terminal.write_all(&bytes).await;
            sent.and(self.terminal.flush().await).map_err(|_| PaneFault::Gone(self.pane.clone()))
        })
    }

    fn resize(&mut self, size: Size) -> BoxFuture<'_, Result<(), PaneFault>> {
        Box::pin(async move {
            let gone = |_| PaneFault::Gone(self.pane.clone());
            tcsetwinsize(&self.terminal, winsize(size)).map_err(gone)?;
            let pid = self.pid.ok_or(PaneFault::Gone(self.pane.clone()))?;
            kill_process(pid, Signal::WINCH).map_err(gone)
        })
    }
}
