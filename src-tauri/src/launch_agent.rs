use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
};

const LABEL: &str = "dev.michiadas.tend.daemon";
use crate::daemon::DAEMON_PATH;

fn xml_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn document(program: &Path, arguments: &[String]) -> String {
    let values = std::iter::once(program.to_string_lossy().into_owned())
        .chain(arguments.iter().cloned())
        .map(|value| format!("    <string>{}</string>", xml_escape(&value)))
        .collect::<Vec<_>>()
        .join("\n");
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>{LABEL}</string>
  <key>ProgramArguments</key>
  <array>
{values}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>{DAEMON_PATH}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ProcessType</key>
  <string>Background</string>
</dict>
</plist>
"#
    )
}

#[derive(Clone, Debug)]
pub struct LaunchAgent {
    path: PathBuf,
}

impl LaunchAgent {
    pub fn new(home_directory: &Path) -> Self {
        Self {
            path: home_directory
                .join("Library/LaunchAgents")
                .join(format!("{LABEL}.plist")),
        }
    }

    pub fn install(&self, program: &Path, arguments: &[String]) -> Result<(), ()> {
        let parent = self.path.parent().ok_or(())?;
        fs::create_dir_all(parent).map_err(|_| ())?;
        let temporary = self
            .path
            .with_extension(format!("tmp-{}", std::process::id()));
        let result = (|| {
            #[cfg(unix)]
            use std::os::unix::fs::OpenOptionsExt;

            let mut options = OpenOptions::new();
            options.write(true).create(true).truncate(true);
            #[cfg(unix)]
            options.mode(0o600);
            let mut file = options.open(&temporary).map_err(|_| ())?;
            file.write_all(document(program, arguments).as_bytes())
                .and_then(|()| file.sync_all())
                .map_err(|_| ())?;
            fs::rename(&temporary, &self.path).map_err(|_| ())
        })();
        if result.is_err() {
            let _ = fs::remove_file(temporary);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::document;

    #[test]
    fn launch_agent_runs_the_daemon_directly_and_escapes_configured_paths() {
        let plist = document(
            Path::new("/Applications/Tend & Tools/tend-daemon"),
            &["--repository-path".into(), "/Users/test/<repo>".into()],
        );

        assert!(plist.contains("<key>RunAtLoad</key>"));
        assert!(plist.contains("<key>KeepAlive</key>"));
        assert!(plist.contains("/Applications/Tend &amp; Tools/tend-daemon"));
        assert!(plist.contains("/Users/test/&lt;repo&gt;"));
        assert!(!plist.contains("Tend.app/Contents/MacOS/tend-native"));
        assert!(plist.contains(super::DAEMON_PATH));
    }
}
