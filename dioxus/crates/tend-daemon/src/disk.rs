//! What Tend's sessions and clones take of this machine's disk, for D11's storage line: their
//! folders measured with POSIX `du`, the disk with POSIX `df`, both in KiB.

use std::io;
use std::path::PathBuf;

use tend_wire::next::StorageSizes;
use tend_world::{Command, Exit, FileKind, Install, World};

pub(crate) struct Disk {
    w: World,
    /// The folders Tend's sessions and clones live in; one not made yet holds nothing.
    held: Vec<PathBuf>,
    /// A folder on the disk they live on.
    on: PathBuf,
}

const KIB: u64 = 1024;

impl Disk {
    /// The install's worktrees and the clones its repository keeps in its data folder.
    pub(crate) fn of(w: World, install: &Install) -> Disk {
        Disk { w, held: vec![install.worktrees.clone(), install.data_dir.join("clones")], on: install.data_dir.clone() }
    }

    pub(crate) async fn sizes(&self) -> StorageSizes {
        match self.measured().await {
            Ok((held_bytes, disk_bytes)) => StorageSizes::Measured { held_bytes, disk_bytes },
            Err(why) => StorageSizes::Unmeasured { why },
        }
    }

    async fn measured(&self) -> Result<(u64, u64), String> {
        let mut there = Vec::new();
        for folder in &self.held {
            match self.w.files.kind(folder).await {
                Ok(FileKind::Missing) => {}
                Ok(_) => there.push(folder.to_string_lossy().into_owned()),
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(format!("{} was not read: {error}", folder.display())),
            }
        }
        let held = match there.is_empty() {
            true => 0,
            false => {
                let du = self.printed("du", [vec!["-s".to_owned(), "-k".to_owned()], there].concat()).await?;
                du.lines().map(|line| first_number(line, 0, "du")).sum::<Result<u64, String>>()?
            }
        };
        let df = self.printed("df", vec!["-P".to_owned(), "-k".to_owned(), self.on.to_string_lossy().into_owned()]).await?;
        let disk = first_number(df.lines().nth(1).unwrap_or_default(), 1, "df")?;
        Ok((held.saturating_mul(KIB), disk.saturating_mul(KIB)))
    }

    async fn printed(&self, program: &str, args: Vec<String>) -> Result<String, String> {
        let out = self.w.processes.run(Command::new(program, "/").args(args)).await;
        match out.exit {
            Exit::Code(0) => Ok(String::from_utf8_lossy(&out.stdout).into_owned()),
            Exit::Code(code) => Err(format!("{program} ended with exit code {code}")),
            Exit::Signal(signal) => Err(format!("{program} was stopped by signal {signal}")),
            Exit::NotStarted(why) => Err(format!("{program} did not start: {why}")),
        }
    }
}

/// The number in column `at` of a line `program` printed.
fn first_number(line: &str, at: usize, program: &str) -> Result<u64, String> {
    line.split_whitespace().nth(at).and_then(|kib| kib.parse().ok()).ok_or_else(|| format!("{program} printed what this cannot read: {line:?}"))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use std::path::Path;

    use tend_world::Bytes;
    use tend_world::{FakeWorld, Output, Script};

    use super::*;

    fn printing(text: &str) -> Script {
        Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from(text.to_owned()), stderr: Bytes::new() })
    }

    fn disk(fake: &FakeWorld) -> Disk {
        Disk::of(fake.world.clone(), &Install::for_checkout(Path::new("/Users/someone"), Path::new("/Users/someone/dev/tend")))
    }

    #[tokio::test]
    async fn sizes_add_the_folders_tend_holds_beside_the_disk_they_sit_on() {
        let fake = FakeWorld::new();
        let disk = disk(&fake);
        for folder in &disk.held {
            fake.world.files.create_dir_all(folder).await.unwrap();
        }
        fake.processes.script("du", printing("40000000\t/a\n1000000\t/b\n"));
        fake.processes.script("df", printing("Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk3s5 500000000 1 1 1% /\n"));

        assert_eq!(disk.sizes().await, StorageSizes::Measured { held_bytes: 41_000_000 * 1024, disk_bytes: 500_000_000 * 1024 });
    }

    #[tokio::test]
    async fn a_folder_not_made_yet_holds_nothing_and_du_is_not_asked() {
        let fake = FakeWorld::new();
        fake.processes.script("df", printing("Filesystem 1024-blocks\n/dev/disk3s5 2048 1 1 1% /\n"));

        assert_eq!(disk(&fake).sizes().await, StorageSizes::Measured { held_bytes: 0, disk_bytes: 2048 * 1024 });
    }

    #[tokio::test]
    async fn a_measure_that_fails_says_why() {
        let fake = FakeWorld::new();
        let disk = disk(&fake);
        fake.world.files.create_dir_all(&disk.held[0]).await.unwrap();
        fake.processes.script("du", Script::Ends(Output { exit: Exit::Code(1), stdout: Bytes::new(), stderr: Bytes::new() }));

        assert_eq!(disk.sizes().await, StorageSizes::Unmeasured { why: "du ended with exit code 1".to_owned() });
    }
}
