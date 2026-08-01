use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::{Component, Path, PathBuf},
    sync::{Arc, Mutex},
};

use serde::{Deserialize, Serialize};

const INVALID_SETTINGS_MESSAGE: &str = "Tend settings contain an invalid path.";
const SETTINGS_UNAVAILABLE_MESSAGE: &str = "Tend settings are unavailable.";
const MAX_SETTINGS_BYTES: u64 = 64 * 1024;
const MAX_REMOTE_HOMES: usize = 8;
const MAX_HOST_LENGTH: usize = 64;

/// A remote home host is a literal SSH alias: user, port, and identity live in
/// the user's SSH config, never here. No `@`, no whitespace.
pub(crate) fn is_valid_home_host(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= MAX_HOST_LENGTH
        && value
            .chars()
            .next()
            .is_some_and(|first| first.is_ascii_alphanumeric())
        && value
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '_' | '.' | '-'))
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TendAppearance {
    #[default]
    Light,
    Dark,
}

/// Absent means on. Every settings file written before the flag existed, and
/// every file belonging to someone who never turned the board off, keeps it.
fn board_enabled_default() -> bool {
    true
}

/// A default-on file omits the key entirely, so an older build — which refuses
/// unknown fields — still reads a file this one wrote. Only someone who
/// actually disabled the board carries the key, and pays for it on a downgrade.
fn board_is_enabled(value: &bool) -> bool {
    *value
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct TendSettings {
    #[serde(default)]
    pub appearance: TendAppearance,
    pub contexts_directory: String,
    pub repository_path: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub remote_homes: Vec<String>,
    #[serde(
        default = "board_enabled_default",
        skip_serializing_if = "board_is_enabled"
    )]
    pub board_enabled: bool,
}

impl TendSettings {
    pub fn defaults(home_directory: &Path) -> Self {
        Self {
            appearance: TendAppearance::Light,
            contexts_directory: home_directory
                .join(".config/tend/contexts")
                .to_string_lossy()
                .into_owned(),
            repository_path: home_directory.to_string_lossy().into_owned(),
            remote_homes: Vec::new(),
            board_enabled: true,
        }
    }

    /// Whether `host` is a configured remote home. The single membership rule
    /// every bridge/attachment command validates a bare host against, so the
    /// webview can never point native at an unconfigured host.
    pub(crate) fn has_remote_home(&self, host: &str) -> bool {
        self.remote_homes.iter().any(|entry| entry == host)
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsIssue {
    pub code: &'static str,
    pub message: &'static str,
}

impl SettingsIssue {
    pub(crate) fn unavailable() -> Self {
        Self {
            code: "settings-unavailable",
            message: SETTINGS_UNAVAILABLE_MESSAGE,
        }
    }

    fn invalid() -> Self {
        Self {
            code: "settings-invalid",
            message: INVALID_SETTINGS_MESSAGE,
        }
    }
}

fn is_unambiguous_absolute_path(value: &str) -> bool {
    let path = Path::new(value);
    !value.is_empty()
        && value.trim() == value
        && !value.contains('\0')
        && path.is_absolute()
        && path
            .components()
            .all(|component| !matches!(component, Component::CurDir | Component::ParentDir))
}

fn are_valid_remote_homes(homes: &[String]) -> bool {
    homes.len() <= MAX_REMOTE_HOMES
        && homes.iter().enumerate().all(|(index, host)| {
            is_valid_home_host(host) && !homes[..index].contains(host)
        })
}

pub fn validate_settings(settings: &TendSettings) -> Result<(), &'static str> {
    if is_unambiguous_absolute_path(&settings.contexts_directory)
        && is_unambiguous_absolute_path(&settings.repository_path)
        && are_valid_remote_homes(&settings.remote_homes)
    {
        Ok(())
    } else {
        Err(INVALID_SETTINGS_MESSAGE)
    }
}

#[derive(Clone, Debug)]
pub struct SettingsStore {
    path: PathBuf,
    defaults: TendSettings,
    save_lock: Arc<Mutex<()>>,
}

impl SettingsStore {
    pub fn new(path: PathBuf, defaults: TendSettings) -> Self {
        Self {
            path,
            defaults,
            save_lock: Arc::new(Mutex::new(())),
        }
    }

    pub fn load_or_create(&self) -> Result<TendSettings, SettingsIssue> {
        match fs::metadata(&self.path) {
            Ok(metadata) if metadata.len() <= MAX_SETTINGS_BYTES && metadata.is_file() => {
                let bytes = fs::read(&self.path).map_err(|_| SettingsIssue::unavailable())?;
                let settings: TendSettings =
                    serde_json::from_slice(&bytes).map_err(|_| SettingsIssue::invalid())?;
                validate_settings(&settings).map_err(|_| SettingsIssue::invalid())?;
                self.ensure_default_contexts_directory(&settings)?;
                Ok(settings)
            }
            Ok(_) => Err(SettingsIssue::invalid()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                self.save(&self.defaults)?;
                self.ensure_default_contexts_directory(&self.defaults)?;
                Ok(self.defaults.clone())
            }
            Err(_) => Err(SettingsIssue::unavailable()),
        }
    }

    fn ensure_default_contexts_directory(
        &self,
        settings: &TendSettings,
    ) -> Result<(), SettingsIssue> {
        if settings.contexts_directory == self.defaults.contexts_directory {
            fs::create_dir_all(&settings.contexts_directory)
                .map_err(|_| SettingsIssue::unavailable())?;
        }
        Ok(())
    }

    pub fn save(&self, settings: &TendSettings) -> Result<(), SettingsIssue> {
        let _save_guard = self
            .save_lock
            .lock()
            .map_err(|_| SettingsIssue::unavailable())?;
        validate_settings(settings).map_err(|_| SettingsIssue::invalid())?;
        let parent = self.path.parent().ok_or_else(SettingsIssue::unavailable)?;
        fs::create_dir_all(parent).map_err(|_| SettingsIssue::unavailable())?;

        let temporary_path = self
            .path
            .with_extension(format!("tmp-{}", std::process::id()));
        let result = (|| {
            #[cfg(unix)]
            use std::os::unix::fs::OpenOptionsExt;

            let mut options = OpenOptions::new();
            options.write(true).create_new(true);
            #[cfg(unix)]
            options.mode(0o600);
            let mut temporary = match options.open(&temporary_path) {
                Ok(file) => file,
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                    fs::remove_file(&temporary_path).map_err(|_| SettingsIssue::unavailable())?;
                    options
                        .open(&temporary_path)
                        .map_err(|_| SettingsIssue::unavailable())?
                }
                Err(_) => return Err(SettingsIssue::unavailable()),
            };
            let mut document =
                serde_json::to_vec_pretty(settings).map_err(|_| SettingsIssue::unavailable())?;
            document.push(b'\n');
            temporary
                .write_all(&document)
                .and_then(|()| temporary.sync_all())
                .map_err(|_| SettingsIssue::unavailable())?;
            fs::rename(&temporary_path, &self.path).map_err(|_| SettingsIssue::unavailable())?;
            Ok(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temporary_path);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use std::{fs, path::PathBuf};

    use super::{SettingsStore, TendAppearance, TendSettings, validate_settings};

    #[test]
    fn settings_require_unambiguous_absolute_paths() {
        let invalid = TendSettings {
            appearance: Default::default(),
            contexts_directory: "/Users/brian/.config/tend/../other".into(),
            repository_path: "relative/repository".into(),
            remote_homes: Vec::new(),
            board_enabled: true,
        };

        assert_eq!(
            validate_settings(&invalid),
            Err("Tend settings contain an invalid path.")
        );
    }

    #[test]
    fn settings_reject_untrimmed_and_nul_paths() {
        for invalid_path in [
            " /Users/tester/repo",
            "/Users/tester/repo ",
            "/Users/tester/\0repo",
        ] {
            let settings = TendSettings {
                appearance: Default::default(),
                contexts_directory: "/Users/tester/.config/tend/contexts".into(),
                repository_path: invalid_path.into(),
                remote_homes: Vec::new(),
                board_enabled: true,
            };

            assert_eq!(
                validate_settings(&settings),
                Err("Tend settings contain an invalid path."),
                "accepted {invalid_path:?}",
            );
        }
    }

    #[test]
    fn settings_decode_rejects_unknown_fields() {
        let decoded = serde_json::from_str::<TendSettings>(
            r#"{"contextsDirectory":"/contexts","repositoryPath":"/repo","extra":true}"#,
        );

        assert!(decoded.is_err());
    }

    #[test]
    fn settings_migrate_existing_files_to_light_and_persist_dark() {
        let directory = std::env::temp_dir().join(format!(
            "tend-native-appearance-migration-{}",
            std::process::id(),
        ));
        let _ = fs::remove_dir_all(&directory);
        fs::create_dir_all(&directory).expect("create settings fixture");
        let path = directory.join("settings.json");
        let contexts_directory = directory.join("contexts");
        let repository_path = directory.join("repository");
        fs::write(
            &path,
            serde_json::to_vec(&serde_json::json!({
                "contextsDirectory": contexts_directory,
                "repositoryPath": repository_path,
            }))
            .expect("encode legacy settings"),
        )
        .expect("write settings without appearance");
        let store = SettingsStore::new(
            path.clone(),
            TendSettings::defaults(&directory.join("home")),
        );

        let existing = store
            .load_or_create()
            .expect("bootstrap settings written before appearance existed");
        assert_eq!(existing.appearance, TendAppearance::Light);

        let dark = TendSettings {
            appearance: TendAppearance::Dark,
            ..existing
        };
        store.save(&dark).expect("persist dark settings");
        let persisted = serde_json::from_slice::<TendSettings>(
            &fs::read(path).expect("read persisted settings"),
        )
        .expect("decode persisted settings");
        assert_eq!(persisted.appearance, TendAppearance::Dark);
        assert_eq!(
            serde_json::to_value(persisted).expect("serialize dark settings")["appearance"],
            "dark",
        );
        fs::remove_dir_all(directory).expect("remove settings fixture");
    }

    #[test]
    fn settings_store_creates_and_repairs_the_default_contexts_directory() {
        let directory = std::env::temp_dir().join(format!(
            "tend-native-settings-{}-{}",
            std::process::id(),
            std::thread::current().name().unwrap_or("test")
        ));
        let _ = fs::remove_dir_all(&directory);
        let defaults = TendSettings::defaults(&directory.join("home"));
        let contexts_directory = PathBuf::from(&defaults.contexts_directory);
        let store = SettingsStore::new(directory.join("settings.json"), defaults.clone());

        assert_eq!(store.load_or_create(), Ok(defaults.clone()));
        assert!(contexts_directory.is_dir());

        fs::remove_dir_all(&contexts_directory).expect("remove default contexts directory");
        assert_eq!(store.load_or_create(), Ok(defaults));
        assert!(contexts_directory.is_dir());

        fs::remove_dir_all(directory).expect("remove settings fixture");
    }

    #[test]
    fn settings_store_leaves_a_missing_custom_contexts_directory_explicit() {
        let directory = std::env::temp_dir().join(format!(
            "tend-native-custom-settings-{}",
            std::process::id(),
        ));
        let _ = fs::remove_dir_all(&directory);
        let defaults = TendSettings::defaults(&directory.join("home"));
        let custom_contexts_directory = directory.join("custom-contexts");
        let custom = TendSettings {
            appearance: Default::default(),
            contexts_directory: custom_contexts_directory.to_string_lossy().into_owned(),
            repository_path: directory.join("repository").to_string_lossy().into_owned(),
            remote_homes: Vec::new(),
            board_enabled: true,
        };
        let store = SettingsStore::new(directory.join("settings.json"), defaults);

        assert_eq!(store.save(&custom), Ok(()));
        assert_eq!(store.load_or_create(), Ok(custom));
        assert!(!custom_contexts_directory.exists());

        fs::remove_dir_all(directory).expect("remove settings fixture");
    }

    #[test]
    fn settings_absent_remote_homes_load_as_an_empty_list() {
        let decoded = serde_json::from_str::<TendSettings>(
            r#"{"contextsDirectory":"/contexts","repositoryPath":"/repo"}"#,
        )
        .expect("legacy settings without remote homes decode");
        assert_eq!(decoded.remote_homes, Vec::<String>::new());
    }

    #[test]
    fn settings_round_trip_preserves_configured_remote_homes() {
        let settings = TendSettings {
            appearance: Default::default(),
            contexts_directory: "/contexts".into(),
            repository_path: "/repo".into(),
            remote_homes: vec!["devbox".into(), "ci-box".into()],
            board_enabled: true,
        };
        let encoded = serde_json::to_value(&settings).expect("serialize remote homes");
        assert_eq!(encoded["remoteHomes"], serde_json::json!(["devbox", "ci-box"]));

        let decoded = serde_json::from_value::<TendSettings>(encoded)
            .expect("decode remote homes round-trip");
        assert_eq!(decoded, settings);
    }

    #[test]
    fn settings_omit_empty_remote_homes_from_the_wire() {
        let settings = TendSettings::defaults(std::path::Path::new("/Users/tester"));
        let encoded = serde_json::to_value(&settings).expect("serialize defaults");
        assert!(encoded.get("remoteHomes").is_none());
    }

    #[test]
    fn settings_reject_invalid_duplicate_or_excessive_remote_homes() {
        let base = TendSettings::defaults(std::path::Path::new("/Users/tester"));
        let invalid_home_sets = [
            vec!["dev box".into()],
            vec!["user@devbox".into()],
            vec!["-leading-dash".into()],
            vec![String::new()],
            vec!["x".repeat(65)],
            vec!["devbox".into(), "devbox".into()],
            (0..9).map(|index| format!("host-{index}")).collect(),
        ];
        for remote_homes in invalid_home_sets {
            let settings = TendSettings {
                remote_homes: remote_homes.clone(),
                ..base.clone()
            };
            assert_eq!(
                validate_settings(&settings),
                Err("Tend settings contain an invalid path."),
                "accepted {remote_homes:?}",
            );
        }

        let valid = TendSettings {
            remote_homes: vec!["devbox".into(), "ci.box_1".into()],
            ..base
        };
        assert_eq!(validate_settings(&valid), Ok(()));
    }

    #[test]
    fn settings_absent_board_flag_loads_as_an_enabled_board() {
        let decoded = serde_json::from_str::<TendSettings>(
            r#"{"contextsDirectory":"/contexts","repositoryPath":"/repo"}"#,
        )
        .expect("settings written before the board flag existed decode");
        assert!(decoded.board_enabled);
    }

    #[test]
    fn settings_round_trip_preserves_a_disabled_board() {
        let settings = TendSettings {
            board_enabled: false,
            ..TendSettings::defaults(std::path::Path::new("/Users/tester"))
        };
        let encoded = serde_json::to_value(&settings).expect("serialize a disabled board");
        assert_eq!(encoded["boardEnabled"], serde_json::json!(false));

        let decoded =
            serde_json::from_value::<TendSettings>(encoded).expect("decode a disabled board");
        assert_eq!(decoded, settings);
    }

    /// The flag is written only by whoever turned the board off. Everyone else's
    /// file stays readable by a build that predates the key and rejects unknown
    /// fields.
    #[test]
    fn settings_omit_the_default_board_flag_from_the_wire() {
        let settings = TendSettings::defaults(std::path::Path::new("/Users/tester"));
        let encoded = serde_json::to_value(&settings).expect("serialize defaults");
        assert!(encoded.get("boardEnabled").is_none());
    }

    #[test]
    fn settings_store_round_trips_a_disabled_board_through_the_file() {
        let directory = std::env::temp_dir()
            .join(format!("tend-native-board-flag-{}", std::process::id()));
        let _ = fs::remove_dir_all(&directory);
        let defaults = TendSettings::defaults(&directory.join("home"));
        let settings_path = directory.join("settings.json");
        let store = SettingsStore::new(settings_path.clone(), defaults.clone());

        // A default-on save leaves the key off the disk entirely.
        assert_eq!(store.save(&defaults), Ok(()));
        let default_document: serde_json::Value =
            serde_json::from_slice(&fs::read(&settings_path).expect("read default settings"))
                .expect("decode default settings document");
        assert!(default_document.get("boardEnabled").is_none());
        assert_eq!(store.load_or_create(), Ok(defaults.clone()));

        // Turning the board off writes the key, and reading it back keeps it off.
        let disabled = TendSettings {
            board_enabled: false,
            ..defaults
        };
        assert_eq!(store.save(&disabled), Ok(()));
        let disabled_document: serde_json::Value =
            serde_json::from_slice(&fs::read(&settings_path).expect("read disabled settings"))
                .expect("decode disabled settings document");
        assert_eq!(disabled_document["boardEnabled"], serde_json::json!(false));
        assert_eq!(store.load_or_create(), Ok(disabled));

        fs::remove_dir_all(directory).expect("remove settings fixture");
    }

    #[test]
    fn settings_store_reclaims_a_stale_same_process_temporary_file() {
        let directory = std::env::temp_dir()
            .join(format!("tend-native-stale-settings-{}", std::process::id(),));
        let _ = fs::remove_dir_all(&directory);
        fs::create_dir_all(&directory).expect("create settings fixture");
        let settings_path = directory.join("settings.json");
        let temporary_path = settings_path.with_extension(format!("tmp-{}", std::process::id()));
        fs::write(&temporary_path, b"partial write").expect("write stale temporary file");
        let defaults = TendSettings::defaults(&directory.join("home"));
        let store = SettingsStore::new(settings_path, defaults.clone());

        assert_eq!(store.save(&defaults), Ok(()));
        assert_eq!(store.load_or_create(), Ok(defaults));
        assert!(!temporary_path.exists());

        fs::remove_dir_all(directory).expect("remove settings fixture");
    }
}
