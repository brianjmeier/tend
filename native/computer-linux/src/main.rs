//! The Linux half of computer use, started by the daemon beside it. It takes the Mac helper's JSON on
//! its input, opens no listener and writes no file.

mod acting;
mod answers;
mod apps;
mod bar;
mod cover;
mod desktop;
mod focus;
mod frames;
mod hand;
mod identity;
mod keyboard;
mod keys;
mod kinds;
mod letters;
mod pages;
mod picture;
mod pointer;
mod windows;

use std::io::BufRead;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// A point on the desktop or in a window, from the top left.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub struct Spot {
    pub x: f64,
    pub y: f64,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase")]
enum Request {
    Bar,
    /// Whether anything keeps Tend from seeing and using windows. The words say what helps.
    Grants,
    /// The bar ended while it may have held a mouse button.
    Release,
}

/// The folder this program and the daemon are in, or why this caller is refused.
fn from_daemon(helper: &Path, parent: &Path) -> Result<PathBuf, String> {
    let is_daemon = parent.file_name().is_some_and(|name| name == "tend-daemon" || name == "tend-runtime");
    match (helper.parent(), parent.parent()) {
        (Some(ours), Some(theirs)) if is_daemon && ours == theirs => Ok(ours.to_owned()),
        _ => Err("This program only runs from the Tend daemon.".to_owned()),
    }
}

fn answered() -> Result<(), String> {
    let helper = identity::program_of(std::process::id());
    let parent = identity::program_of(std::os::unix::process::parent_id());
    let folder = helper
        .zip(parent)
        .ok_or_else(|| "Tend could not tell which program asks for computer use.".to_owned())
        .and_then(|(helper, parent)| from_daemon(&helper, &parent))?;
    desktop::finds();
    let mut line = String::new();
    std::io::stdin().lock().read_line(&mut line).map_err(|error| error.to_string())?;
    // Home's overlay asks this program for more than a Linux desktop has.
    match serde_json::from_str(&line).map_err(|_| "This needs Tend for macOS.".to_owned())? {
        Request::Bar => bar::run(&folder),
        Request::Grants => desktop::refusal().map_or(Ok(()), Err),
        Request::Release => windows::Desk::open().and_then(|desk| pointer::lets_go(&desk)).map(|_| ()).map_err(|error| error.to_string()),
    }
}

fn main() {
    if let Err(why) = answered() {
        eprint!("{why}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_only_the_daemon_beside_it() {
        let helper = Path::new("/opt/tend/bin/tend-computer");
        assert_eq!(from_daemon(helper, Path::new("/opt/tend/bin/tend-daemon")), Ok(PathBuf::from("/opt/tend/bin")));
        assert!(from_daemon(helper, Path::new("/opt/tend/bin/tend-runtime")).is_ok());
        assert!(from_daemon(helper, Path::new("/tmp/tend-daemon")).is_err());
        assert!(from_daemon(helper, Path::new("/opt/tend/bin/bash")).is_err());
    }
}
