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

#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TendAppearance {
    Light,
    #[default]
    Dark,
    System,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct TendSettings {
    #[serde(default)]
    pub appearance: TendAppearance,
    pub contexts_directory: String,
    /// 0.1.10 and earlier wrote a repository path here; nothing ever consumed
    /// it. The field exists only so an old file still decodes — a save drops
    /// the key, which is the whole migration. (A downgrade past that save
    /// would find the key missing and refuse the file; restoring the old
    /// line by hand is the recovery.)
    #[serde(default, skip_serializing)]
    pub repository_path: Option<String>,
    /// 0.1.14 and earlier kept a board ordering policy here; the Board is
    /// deterministic now and dragging owns the order. The field exists only
    /// so an old file still decodes — a save drops the key, which is the
    /// whole migration.
    #[serde(default, skip_serializing)]
    pub context_order: Option<String>,
    /// 0.1.39 and earlier kept the whiteboard's opt-in here; the whiteboard
    /// is core now, like the chat, and nothing consumes the flag. The field
    /// exists only so an old file still decodes — a save drops the key, which
    /// is the whole migration.
    #[serde(default, skip_serializing)]
    pub board_enabled: Option<bool>,
}

impl TendSettings {
    pub fn defaults(home_directory: &Path) -> Self {
        Self {
            appearance: TendAppearance::Dark,
            contexts_directory: home_directory
                .join(".config/tend/contexts")
                .to_string_lossy()
                .into_owned(),
            repository_path: None,
            context_order: None,
            board_enabled: None,
        }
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

pub fn validate_settings(settings: &TendSettings) -> Result<(), &'static str> {
    if is_unambiguous_absolute_path(&settings.contexts_directory) {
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
            #[allow(clippy::let_underscore_must_use, reason = "the write already failed and its error is returned; the temporary file is best-effort cleanup")]
            let _ = fs::remove_file(&temporary_path);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::let_underscore_must_use, reason = "fixture cleanup, reaping and channel sends in tests are best effort")]
    use std::{fs, path::PathBuf};

    use super::{SettingsStore, TendAppearance, TendSettings, validate_settings};

    /// 0.1.14 and earlier kept an ordering policy; the Board is deterministic
    /// now. An old file must still decode, and the next save sheds the key.
    #[test]
    fn settings_tolerate_and_shed_the_legacy_context_order() {
        let decoded = serde_json::from_str::<TendSettings>(
            r#"{"contextsDirectory":"/contexts","contextOrder":"directory"}"#,
        )
        .expect("a 0.1.14 settings file decodes");
        assert_eq!(decoded.context_order.as_deref(), Some("directory"));

        let encoded = serde_json::to_value(decoded).expect("serialize migrated settings");
        assert!(encoded.get("contextOrder").is_none());
    }

    #[test]
    fn system_appearance_survives_settings_store_restart() {
        let directory = std::env::temp_dir().join(format!("tend-system-settings-{}", std::process::id()));
        let defaults = TendSettings::defaults(&directory.join("home"));
        let path = directory.join("settings.json");
        let system: TendSettings = serde_json::from_value(serde_json::json!({
            "appearance": "system",
            "contextsDirectory": directory.join("contexts"),
        })).expect("decode system preference");
        let store = SettingsStore::new(path.clone(), defaults.clone());
        store.save(&system).expect("save system preference");
        drop(store);
        let restarted = SettingsStore::new(path, defaults);
        let restored = restarted.load_or_create().expect("restore system preference");
        assert_eq!(restored, system);
        assert_eq!(serde_json::to_value(restored).unwrap()["appearance"], "system");
        fs::remove_dir_all(directory).expect("remove settings fixture");
    }

    #[test]
    fn appearance_decoding_preserves_legacy_values_and_refuses_invalid_preferences() {
        for appearance in ["light", "dark"] {
            let decoded: TendSettings = serde_json::from_value(serde_json::json!({
                "appearance": appearance, "contextsDirectory": "/contexts",
            })).expect("decode existing appearance");
            assert_eq!(serde_json::to_value(decoded).unwrap()["appearance"], appearance);
        }
        for appearance in [serde_json::json!("auto"), serde_json::json!("System"), serde_json::json!(null), serde_json::json!(true)] {
            assert!(serde_json::from_value::<TendSettings>(serde_json::json!({
                "appearance": appearance, "contextsDirectory": "/contexts",
            })).is_err());
        }
    }

    #[test]
    fn settings_require_unambiguous_absolute_paths() {
        let invalid = TendSettings {
            appearance: Default::default(),
            contexts_directory: "/Users/brian/.config/tend/../other".into(),
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
        };

        assert_eq!(
            validate_settings(&invalid),
            Err("Tend settings contain an invalid path.")
        );
    }

    #[test]
    fn settings_reject_untrimmed_and_nul_paths() {
        for invalid_path in [
            " /Users/tester/contexts",
            "/Users/tester/contexts ",
            "/Users/tester/\0contexts",
        ] {
            let settings = TendSettings {
                appearance: Default::default(),
                contexts_directory: invalid_path.into(),
                repository_path: None,
                context_order: Default::default(),
                board_enabled: None,
            };

            assert_eq!(
                validate_settings(&settings),
                Err("Tend settings contain an invalid path."),
                "accepted {invalid_path:?}",
            );
        }
    }

    /// 0.1.10 and earlier wrote `repositoryPath`; nothing consumed it. An old
    /// file must still decode, and the next save must drop the key for good.
    #[test]
    fn settings_tolerate_and_shed_the_legacy_repository_path() {
        let decoded = serde_json::from_str::<TendSettings>(
            r#"{"contextsDirectory":"/contexts","repositoryPath":"/repo"}"#,
        )
        .expect("a 0.1.10 settings file decodes");
        assert_eq!(decoded.repository_path.as_deref(), Some("/repo"));

        let encoded = serde_json::to_value(decoded).expect("serialize migrated settings");
        assert!(encoded.get("repositoryPath").is_none());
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
        assert_eq!(existing.appearance, TendAppearance::Dark);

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
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
        };
        let store = SettingsStore::new(directory.join("settings.json"), defaults);

        assert_eq!(store.save(&custom), Ok(()));
        assert_eq!(store.load_or_create(), Ok(custom));
        assert!(!custom_contexts_directory.exists());

        fs::remove_dir_all(directory).expect("remove settings fixture");
    }

    /// The whiteboard flag is retired: a file a 0.1.39 wrote with it still
    /// decodes, and the next save drops the key.
    #[test]
    fn settings_still_carrying_the_retired_board_flag_decode_and_a_save_drops_it() {
        let decoded = serde_json::from_str::<TendSettings>(
            r#"{"contextsDirectory":"/contexts","boardEnabled":true}"#,
        )
        .expect("settings that still carry the retired board flag decode");
        assert_eq!(decoded.board_enabled, Some(true));
        let encoded = serde_json::to_value(&decoded).expect("serialize settings");
        assert!(encoded.get("boardEnabled").is_none());

        let never = serde_json::from_str::<TendSettings>(r#"{"contextsDirectory":"/contexts"}"#)
            .expect("settings that never mention the flag decode");
        assert_eq!(never.board_enabled, None);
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
