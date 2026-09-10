//! The daemon's log file, as the shell hands it over.
//!
//! The shell spawns the daemon with stdout and stderr on an append-mode
//! descriptor to `<state>/daemon.log`, so every diagnostic the daemon or its
//! workers print survives the process. The daemon owns the file while it runs
//! (`apps/daemon/src/runtime/daemon-log.ts` writes and rotates it in place);
//! the shell's part is to open it, rotate a full one by rename *before* a
//! spawn — when nothing holds a descriptor — and to leave its own short line
//! when it restarts the daemon or gives up on it.
//!
//! The three numbers are copies of `packages/protocol/src/daemon-log.ts`; the
//! test below reads that file and refuses a drift.

use std::{
    fs::{File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

pub(crate) const DAEMON_LOG_FILENAME: &str = "daemon.log";
pub(crate) const DAEMON_LOG_ROTATE_BYTES: u64 = 4 * 1024 * 1024;
pub(crate) const DAEMON_LOG_GENERATIONS: u32 = 3;

pub(crate) fn daemon_log_path(state_directory: &Path) -> PathBuf {
    state_directory.join(DAEMON_LOG_FILENAME)
}

fn generation_path(path: &Path, generation: u32) -> PathBuf {
    let mut named = path.as_os_str().to_owned();
    named.push(format!(".{generation}"));
    PathBuf::from(named)
}

/// Shift `daemon.log` into `daemon.log.1` (and so on up to the kept count)
/// once it has reached the size. Rename is right here and only here: no
/// process holds the file between one daemon's exit and the next one's
/// spawn, so nothing keeps writing into the retired generation.
pub(crate) fn rotate_if_full(path: &Path, rotate_bytes: u64, generations: u32) -> io::Result<()> {
    let size = match std::fs::metadata(path) {
        Ok(metadata) => metadata.len(),
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    if size < rotate_bytes {
        return Ok(());
    }
    for generation in (1..generations).rev() {
        match std::fs::rename(
            generation_path(path, generation),
            generation_path(path, generation + 1),
        ) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(error),
        }
    }
    std::fs::rename(path, generation_path(path, 1))
}

fn open_append(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.append(true).create(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)
}

/// The descriptor a daemon child is spawned with: the live log, rotated first
/// when it is full, opened for append so a later daemon never truncates what
/// an earlier one wrote.
pub(crate) fn open_daemon_log(state_directory: &Path) -> io::Result<File> {
    let path = daemon_log_path(state_directory);
    rotate_if_full(&path, DAEMON_LOG_ROTATE_BYTES, DAEMON_LOG_GENERATIONS)?;
    open_append(&path)
}

/// One shell-authored line in the daemon's log, in the daemon's own format:
/// `<utc time> <level> shell: <message>`. Best effort — a note the shell
/// cannot write is not a reason to stop supervising.
pub(crate) fn note(state_directory: &Path, level: &str, message: &str) {
    let path = daemon_log_path(state_directory);
    let Ok(mut file) = open_append(&path) else {
        return;
    };
    #[allow(clippy::let_underscore_must_use, reason = "a shell note the log cannot take is dropped by design: the supervisor never stops over its own diagnostics")]
    let _ = writeln!(file, "{} {:<5} shell: {message}", utc_now_iso8601(), level);
}

fn utc_now_iso8601() -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    format_iso8601(now.as_secs(), now.subsec_millis())
}

/// Civil date from days since 1970-01-01 (Howard Hinnant's algorithm), so the
/// shell's line sorts beside the daemon's `Date.toISOString()` ones.
fn format_iso8601(unix_seconds: u64, millis: u32) -> String {
    let days = i64::try_from(unix_seconds / 86_400).unwrap_or(0);
    let seconds_of_day = unix_seconds % 86_400;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let day_of_era = z.rem_euclid(146_097);
    let year_of_era = (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_index = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_index + 2) / 5 + 1;
    let month = if month_index < 10 { month_index + 3 } else { month_index - 9 };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{millis:03}Z",
        seconds_of_day / 3_600,
        (seconds_of_day % 3_600) / 60,
        seconds_of_day % 60,
    )
}

#[cfg(test)]
mod tests {
    #![allow(clippy::let_underscore_must_use, reason = "fixture cleanup in tests is best effort: a missing directory is the normal first run")]
    use super::{
        DAEMON_LOG_FILENAME, DAEMON_LOG_GENERATIONS, DAEMON_LOG_ROTATE_BYTES, daemon_log_path,
        format_iso8601, note, open_daemon_log, rotate_if_full,
    };

    const PROTOCOL_SOURCE: &str = include_str!("../../../../packages/protocol/src/daemon-log.ts");

    fn exported_literal(name: &str) -> String {
        let line = PROTOCOL_SOURCE
            .lines()
            .find(|line| line.starts_with(&format!("export const {name} = ")))
            .unwrap_or_else(|| panic!("packages/protocol/src/daemon-log.ts no longer exports {name}"));
        line.split_once(" = ")
            .map(|(_, value)| value.trim().trim_matches('"').to_owned())
            .expect("an exported value")
    }

    fn evaluate_product(expression: &str) -> u64 {
        expression
            .split('*')
            .map(|factor| factor.trim().parse::<u64>().expect("a numeric factor"))
            .product()
    }

    fn fixture_directory(name: &str) -> std::path::PathBuf {
        let directory = std::env::temp_dir().join(format!("tend-daemon-log-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).expect("create log fixture");
        directory
    }

    /// The shell's copy of the log constants must be the daemon's. Rotation
    /// on both sides reads the same numbers or one side keeps a file the
    /// other has already retired.
    #[test]
    fn the_log_constants_match_the_shared_protocol_module() {
        assert_eq!(exported_literal("DAEMON_LOG_FILENAME"), DAEMON_LOG_FILENAME);
        assert_eq!(
            evaluate_product(&exported_literal("DAEMON_LOG_ROTATE_BYTES")),
            DAEMON_LOG_ROTATE_BYTES
        );
        assert_eq!(
            evaluate_product(&exported_literal("DAEMON_LOG_GENERATIONS")),
            u64::from(DAEMON_LOG_GENERATIONS)
        );
    }

    #[test]
    fn a_full_log_is_shifted_through_its_generations_before_the_next_open() {
        let directory = fixture_directory("rotate");
        let path = daemon_log_path(&directory);
        std::fs::write(&path, "one").expect("seed the log");
        std::fs::write(super::generation_path(&path, 1), "older").expect("seed .1");
        std::fs::write(super::generation_path(&path, 2), "oldest").expect("seed .2");

        rotate_if_full(&path, 3, 3).expect("rotate");

        assert!(!path.exists());
        assert_eq!(std::fs::read_to_string(super::generation_path(&path, 1)).unwrap(), "one");
        assert_eq!(std::fs::read_to_string(super::generation_path(&path, 2)).unwrap(), "older");
        assert_eq!(std::fs::read_to_string(super::generation_path(&path, 3)).unwrap(), "oldest");
        assert!(!super::generation_path(&path, 4).exists(), "a fourth generation was kept");

        // Under the size, nothing moves; a missing file is not an error.
        std::fs::write(&path, "hi").expect("seed a small log");
        rotate_if_full(&path, 3, 3).expect("rotate a small log");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "hi");
        std::fs::remove_file(&path).unwrap();
        rotate_if_full(&path, 3, 3).expect("rotate a missing log");
        std::fs::remove_dir_all(directory).expect("remove log fixture");
    }

    #[test]
    fn the_child_descriptor_appends_privately_and_the_shell_note_uses_the_daemon_format() {
        let directory = fixture_directory("open");
        let path = daemon_log_path(&directory);
        std::fs::write(&path, "earlier daemon\n").expect("seed the log");

        let mut file = open_daemon_log(&directory).expect("open the log");
        std::io::Write::write_all(&mut file, b"child line\n").expect("write as the child");
        drop(file);
        note(&directory, "warn", "restarted the daemon after an unexpected exit");

        let contents = std::fs::read_to_string(&path).unwrap();
        assert!(contents.starts_with("earlier daemon\nchild line\n"), "{contents}");
        let last = contents.lines().last().unwrap();
        assert!(last.ends_with(" warn  shell: restarted the daemon after an unexpected exit"), "{last}");
        assert_eq!(last.len(), "2026-09-10T08:00:00.000Z".len() + " warn  shell: restarted the daemon after an unexpected exit".len());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let fresh = fixture_directory("open-fresh");
            drop(open_daemon_log(&fresh).expect("create the log"));
            let mode = std::fs::metadata(daemon_log_path(&fresh)).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
            std::fs::remove_dir_all(fresh).unwrap();
        }
        std::fs::remove_dir_all(directory).expect("remove log fixture");
    }

    #[test]
    fn the_timestamp_is_utc_iso8601() {
        assert_eq!(format_iso8601(0, 0), "1970-01-01T00:00:00.000Z");
        assert_eq!(format_iso8601(1_788_940_800, 7), "2026-09-09T08:00:00.007Z");
        assert_eq!(format_iso8601(951_782_400, 0), "2000-02-29T00:00:00.000Z");
    }
}
