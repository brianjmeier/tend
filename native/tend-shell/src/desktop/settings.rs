use crate::desktop::{
    atomic_file::replace_private_file,
    initial_sources::{InitialSources, InitialSourcesMetadata},
    issue::Issue,
};
use std::{
    fs,
    path::{Component, Path, PathBuf},
    sync::{Arc, Mutex},
};

use serde::{Deserialize, Serialize};

const INVALID_SETTINGS_MESSAGE: &str = "Tend settings contain an invalid path.";
const INVALID_HEARTBEAT_MESSAGE: &str = "Tend settings name a heartbeat outside its bounds.";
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

/// The heartbeat every connection keeps (`connection-state.ts`): a probe
/// every `interval_ms`, dead at `misses_before_dead` misses. Written by
/// hand into settings.json; the daemon takes it on its argv, and a value
/// outside the shared bounds refuses the file. Absent, the defaults stand.
#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct HeartbeatSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interval_ms: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub misses_before_dead: Option<u32>,
}

impl HeartbeatSettings {
    /// The bounds `decodeHeartbeatPolicy` enforces on the daemon.
    pub const INTERVAL_MS: std::ops::RangeInclusive<u32> = 1_000..=60_000;
    pub const MISSES: std::ops::RangeInclusive<u32> = 2..=20;

    fn is_valid(&self) -> bool {
        self.interval_ms.is_none_or(|value| Self::INTERVAL_MS.contains(&value))
            && self.misses_before_dead.is_none_or(|value| Self::MISSES.contains(&value))
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct TendSettings {
    #[serde(default)]
    pub appearance: TendAppearance,
    pub contexts_directory: String,
    /// The connection heartbeat, when a person set one (CS-03). The
    /// renderer's settings form does not carry it; `native_settings_update`
    /// keeps the stored value when the form's copy has none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heartbeat: Option<HeartbeatSettings>,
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
            heartbeat: None,
            repository_path: None,
            context_order: None,
            board_enabled: None,
        }
    }

    /// The stored heartbeat survives a save from a form that does not carry it.
    pub fn keeping_heartbeat_of(mut self, stored: &TendSettings) -> Self {
        if self.heartbeat.is_none() {
            self.heartbeat = stored.heartbeat;
        }
        self
    }
}

pub type SettingsIssue = Issue;

pub(crate) const fn settings_unavailable() -> SettingsIssue {
    Issue::new("settings-unavailable", SETTINGS_UNAVAILABLE_MESSAGE)
}

const fn settings_invalid() -> SettingsIssue {
    Issue::new("settings-invalid", INVALID_SETTINGS_MESSAGE)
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
    if !is_unambiguous_absolute_path(&settings.contexts_directory) {
        return Err(INVALID_SETTINGS_MESSAGE);
    }
    if !settings.heartbeat.is_none_or(|heartbeat| heartbeat.is_valid()) {
        return Err(INVALID_HEARTBEAT_MESSAGE);
    }
    Ok(())
}

#[derive(Clone, Debug)]
pub struct SettingsStore {
    path: PathBuf,
    defaults: TendSettings,
    save_lock: Arc<Mutex<()>>,
    initial_sources: Option<InitialSources>,
}

impl SettingsStore {
    pub fn new(path: PathBuf, defaults: TendSettings) -> Self {
        Self {
            path,
            defaults,
            save_lock: Arc::new(Mutex::new(())),
            initial_sources: None,
        }
    }

    pub fn with_initial_sources(mut self, initial_sources: InitialSources) -> Self {
        self.initial_sources = Some(initial_sources);
        self
    }

    pub(crate) fn initial_sources_metadata(&self) -> Option<InitialSourcesMetadata> {
        self.initial_sources.as_ref()?.metadata()
    }

    pub fn load_or_create(&self) -> Result<TendSettings, SettingsIssue> {
        let _save_guard = self.save_lock.lock().map_err(|_| settings_unavailable())?;
        let existing = self.read_existing()?;
        if let Some(initial_sources) = &self.initial_sources {
            let contexts = existing.as_ref().unwrap_or(&self.defaults);
            initial_sources.initialize(&self.path, Path::new(&contexts.contexts_directory));
        }
        let settings = match existing {
            Some(settings) => settings,
            None => match self.read_existing()? {
                Some(settings) => settings,
                None => {
                    self.save_unlocked(&self.defaults)?;
                    self.defaults.clone()
                }
            },
        };
        self.ensure_default_contexts_directory(&settings)?;
        Ok(settings)
    }

    fn read_existing(&self) -> Result<Option<TendSettings>, SettingsIssue> {
        match fs::metadata(&self.path) {
            Ok(metadata) if metadata.len() <= MAX_SETTINGS_BYTES && metadata.is_file() => {
                let bytes = fs::read(&self.path).map_err(|_| settings_unavailable())?;
                let settings: TendSettings =
                    serde_json::from_slice(&bytes).map_err(|_| settings_invalid())?;
                validate_settings(&settings).map_err(|_| settings_invalid())?;
                Ok(Some(settings))
            }
            Ok(_) => Err(settings_invalid()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(_) => Err(settings_unavailable()),
        }
    }

    fn ensure_default_contexts_directory(
        &self,
        settings: &TendSettings,
    ) -> Result<(), SettingsIssue> {
        if settings.contexts_directory == self.defaults.contexts_directory {
            fs::create_dir_all(&settings.contexts_directory)
                .map_err(|_| settings_unavailable())?;
        }
        Ok(())
    }

    pub fn save(&self, settings: &TendSettings) -> Result<(), SettingsIssue> {
        let _save_guard = self.save_lock.lock().map_err(|_| settings_unavailable())?;
        self.save_unlocked(settings)
    }

    fn save_unlocked(&self, settings: &TendSettings) -> Result<(), SettingsIssue> {
        validate_settings(settings).map_err(|_| settings_invalid())?;
        let parent = self.path.parent().ok_or_else(settings_unavailable)?;
        fs::create_dir_all(parent).map_err(|_| settings_unavailable())?;

        let mut document =
            serde_json::to_vec_pretty(settings).map_err(|_| settings_unavailable())?;
        document.push(b'\n');
        replace_private_file(&self.path, &document).map_err(|_| settings_unavailable())
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::let_underscore_must_use, reason = "fixture cleanup, reaping and channel sends in tests are best effort")]
    use std::{fs, path::PathBuf};

    use super::{HeartbeatSettings, INVALID_HEARTBEAT_MESSAGE, SettingsStore, TendAppearance, TendSettings, validate_settings};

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
            heartbeat: None,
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
    fn a_heartbeat_is_kept_within_its_bounds_and_survives_a_form_without_it() {
        let decoded: TendSettings = serde_json::from_value(serde_json::json!({
            "contextsDirectory": "/contexts", "heartbeat": { "intervalMs": 10000, "missesBeforeDead": 5 },
        })).expect("a heartbeat decodes");
        assert_eq!(decoded.heartbeat, Some(HeartbeatSettings { interval_ms: Some(10_000), misses_before_dead: Some(5) }));
        assert_eq!(validate_settings(&decoded), Ok(()));
        let encoded = serde_json::to_value(&decoded).unwrap();
        assert_eq!(encoded["heartbeat"]["missesBeforeDead"], 5);
        for heartbeat in [
            serde_json::json!({ "missesBeforeDead": 1 }),
            serde_json::json!({ "intervalMs": 500 }),
            serde_json::json!({ "intervalMs": 61000 }),
        ] {
            let invalid: TendSettings = serde_json::from_value(serde_json::json!({
                "contextsDirectory": "/contexts", "heartbeat": heartbeat,
            })).expect("decodes; validation refuses");
            assert_eq!(validate_settings(&invalid), Err(INVALID_HEARTBEAT_MESSAGE), "{heartbeat}");
        }
        /* The form never carries it: a save from the form keeps the stored one. */
        let from_form: TendSettings = serde_json::from_value(serde_json::json!({
            "appearance": "light", "contextsDirectory": "/contexts",
        })).unwrap();
        let merged = from_form.keeping_heartbeat_of(&decoded);
        assert_eq!(merged.heartbeat, decoded.heartbeat);
        assert_eq!(merged.appearance, TendAppearance::Light);
        let plain = TendSettings::defaults(std::path::Path::new("/home/x"));
        assert!(serde_json::to_value(plain).unwrap().get("heartbeat").is_none(), "absent stays absent on the wire");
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
                heartbeat: None,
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
            heartbeat: None,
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
        let temporary_path = crate::desktop::atomic_file::temporary_beside(&settings_path);
        fs::write(&temporary_path, b"partial write").expect("write stale temporary file");
        let defaults = TendSettings::defaults(&directory.join("home"));
        let store = SettingsStore::new(settings_path, defaults.clone());

        assert_eq!(store.save(&defaults), Ok(()));
        assert_eq!(store.load_or_create(), Ok(defaults));
        assert!(!temporary_path.exists());

        fs::remove_dir_all(directory).expect("remove settings fixture");
    }
}
