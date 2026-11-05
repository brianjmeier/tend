//! Ogidoc's `--agent-cmd` bridge and its turn files. Ogidoc runs the bridge once for each prompt,
//! with the prompt on its standard input; the bridge writes it to `turn-N.prompt` and waits for
//! `turn-N.reply`, which it prints as the agent's reply, or for `turn-N.withdrawn`,
//! when it exits 1. It runs as the daemon, so its turns live in the session's own Ogidoc home, never
//! in the Builder's checkout, and the Builder answers only through `ogidoc.reply`. It writes no file
//! by a name already taken and reads no reply that is a link. It is never a file itself: its words
//! go in the command, so nothing the Builder writes changes what Ogidoc runs.

use std::io;
use std::path::{Path, PathBuf};

use tend_sdk::world::{Bytes, FileKind, Files};

/// The bridge Ogidoc runs for each prompt, with the turns folder as its one argument.
pub const BRIDGE: &str = r#"#!/bin/sh
set -C
umask 077
dir="$1"
ogidoc=$PPID
mkdir -p "$dir" || exit 1
n=$(( $(ls "$dir" | grep -c '\.prompt$') + 1 ))
turn="$dir/turn-$n"
if [ -e "$turn.prompt" ] || [ -L "$turn.prompt" ]; then exit 1; fi
part=$(mktemp "$dir/.turn-$n.XXXXXX") || exit 1
cat >> "$part" && mv "$part" "$turn.prompt" || exit 1
withdraw() { [ -L "$turn.withdrawn" ] || : >> "$turn.withdrawn"; exit 1; }
trap withdraw TERM INT HUP
while :; do
  if [ -e "$turn.withdrawn" ] || [ -L "$turn.withdrawn" ]; then exit 1; fi
  if [ -L "$turn.reply" ]; then exit 1; fi
  if [ -f "$turn.reply" ]; then cat "$turn.reply"; exit 0; fi
  if ! kill -0 "$ogidoc" 2>/dev/null; then withdraw; fi
  sleep 0.2
done
"#;

/// One prompt Ogidoc gave the bridge: `turn-N`, its words, and whether it was answered or withdrawn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Turn {
    pub key: String,
    pub number: u32,
    pub prompt: String,
    pub replied: bool,
    pub withdrawn: bool,
}

impl Turn {
    /// A prompt the Builder still owes a reply.
    pub fn waits(&self) -> bool {
        !self.replied && !self.withdrawn
    }
}

pub struct Turns<'a> {
    files: &'a dyn Files,
    folder: PathBuf,
}

fn quoted(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

fn number_of(path: &Path) -> Option<u32> {
    path.file_name()?.to_str()?.strip_prefix("turn-")?.strip_suffix(".prompt")?.parse().ok()
}

impl<'a> Turns<'a> {
    /// The turns of the Ogidoc that runs under `home`, the session's own.
    pub fn in_home(files: &'a dyn Files, home: &Path) -> Turns<'a> {
        Turns { files, folder: home.to_path_buf() }
    }

    fn turns(&self) -> PathBuf {
        self.folder.join("turns")
    }

    /// Refuses a home or turns folder that is a link, which could lead into another session's turns.
    async fn confined(&self) -> io::Result<()> {
        for path in [self.folder.clone(), self.turns()] {
            if let FileKind::Symlink { .. } | FileKind::File | FileKind::Other = self.files.kind(&path).await? {
                return Err(io::Error::new(io::ErrorKind::PermissionDenied, format!("{} is a link or a file, not this session's own folder", path.display())));
            }
        }
        Ok(())
    }

    /// Makes the turns folder and answers the command Ogidoc runs the bridge by.
    ///
    /// # Errors
    /// When the folder is a link or cannot be written.
    pub async fn bridge_command(&self) -> io::Result<String> {
        self.confined().await?;
        self.files.create_dir_all(&self.turns()).await?;
        Ok(format!("sh -c {} ogidoc-bridge {}", quoted(BRIDGE), quoted(&self.turns().display().to_string())))
    }

    /// The newest prompt, none before Ogidoc's first.
    ///
    /// # Errors
    /// When the folder is a link, or it or the prompt cannot be read.
    pub async fn latest(&self) -> io::Result<Option<Turn>> {
        self.confined().await?;
        let listed = match self.files.list(&self.turns()).await {
            Ok(listed) => listed,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error),
        };
        let Some(number) = listed.iter().filter_map(|path| number_of(path)).max() else { return Ok(None) };
        let key = format!("turn-{number}");
        let path = self.turns().join(format!("{key}.prompt"));
        if self.files.kind(&path).await? != FileKind::File {
            return Err(io::Error::new(io::ErrorKind::PermissionDenied, format!("{} is not a plain file the bridge wrote", path.display())));
        }
        let prompt = self.files.read(&path).await?;
        let has = |ending: &str| listed.iter().any(|path| path.file_name().and_then(|name| name.to_str()) == Some(&format!("{key}.{ending}")));
        let (replied, withdrawn) = (has("reply"), has("withdrawn"));
        Ok(Some(Turn { key, number, prompt: String::from_utf8_lossy(&prompt).into_owned(), replied, withdrawn }))
    }

    /// Gives the bridge the reply to `key`, whole: it never reads half of one.
    ///
    /// # Errors
    /// When the folder is a link or the reply cannot be written.
    pub async fn reply(&self, key: &str, reply: &str) -> io::Result<()> {
        self.confined().await?;
        let part = self.turns().join(format!("{key}.reply.part"));
        self.files.write_atomic(&part, Bytes::from(reply.to_owned())).await?;
        self.files.rename(&part, &self.turns().join(format!("{key}.reply"))).await
    }

    /// Withdraws `key`: its bridge exits 1 and no reply to it is used.
    ///
    /// # Errors
    /// When the folder is a link or the mark cannot be written.
    pub async fn withdraw(&self, key: &str) -> io::Result<()> {
        self.confined().await?;
        self.files.write_atomic(&self.turns().join(format!("{key}.withdrawn")), Bytes::new()).await
    }
}
