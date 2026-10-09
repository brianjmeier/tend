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

#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct HeartbeatSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interval_ms: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub misses_before_dead: Option<u32>,
}

impl HeartbeatSettings {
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
    #[serde(alias = "contextsDirectory")]
    pub stations_directory: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heartbeat: Option<HeartbeatSettings>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub carry_roots: Vec<String>,
    #[serde(default, skip_serializing)]
    pub repository_path: Option<String>,
    #[serde(default, skip_serializing)]
    pub context_order: Option<String>,
    #[serde(default, skip_serializing)]
    pub board_enabled: Option<bool>,
}

impl TendSettings {
    pub fn defaults(home_directory: &Path) -> Self {
        let configuration = home_directory.join(".config/tend");
        let stations = configuration.join("stations");
        let legacy_root = configuration.join("contexts");
        let root = if !stations.exists() && legacy_root.is_dir() { legacy_root } else { stations };
        Self {
            appearance: TendAppearance::Dark,
            stations_directory: root.to_string_lossy().into_owned(),
            heartbeat: None,
            repository_path: None,
            context_order: None,
            board_enabled: None,
            carry_roots: Vec::new(),
        }
    }

    pub fn keeping_file_only_of(mut self, stored: &TendSettings) -> Self {
        if self.heartbeat.is_none() {
            self.heartbeat = stored.heartbeat;
        }
        if self.carry_roots.is_empty() {
            self.carry_roots = stored.carry_roots.clone();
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
    if !is_unambiguous_absolute_path(&settings.stations_directory)
        || !settings.carry_roots.iter().all(|root| is_unambiguous_absolute_path(root))
    {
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
            let stations = existing.as_ref().unwrap_or(&self.defaults);
            initial_sources.initialize(&self.path, Path::new(&stations.stations_directory));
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
        self.ensure_default_stations_directory(&settings)?;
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

    fn ensure_default_stations_directory(
        &self,
        settings: &TendSettings,
    ) -> Result<(), SettingsIssue> {
        if settings.stations_directory == self.defaults.stations_directory {
            fs::create_dir_all(&settings.stations_directory)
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

    #[test]
    fn settings_read_the_pre_rename_directory_key_and_save_the_station_key() {
        let decoded = serde_json::from_str::<TendSettings>(
            r#"{"appearance":"light","contextsDirectory":"/Users/brian/.config/tend/legacy-root"}"#,
        )
        .expect("a pre-rename settings file decodes");
        assert_eq!(decoded.stations_directory, "/Users/brian/.config/tend/legacy-root");

        let encoded = serde_json::to_value(decoded).expect("serialize migrated settings");
        assert_eq!(encoded["stationsDirectory"], "/Users/brian/.config/tend/legacy-root");
        assert!(encoded.get("contextsDirectory").is_none());
    }

    #[test]
    fn defaults_keep_a_pre_rename_root_until_a_stations_root_exists() {
        let home = tempfile::tempdir().expect("home");
        let configuration = home.path().join(".config/tend");
        assert!(TendSettings::defaults(home.path()).stations_directory.ends_with(".config/tend/stations"));
        fs::create_dir_all(configuration.join("contexts")).expect("legacy root");
        assert!(TendSettings::defaults(home.path()).stations_directory.ends_with(".config/tend/contexts"));
        fs::create_dir_all(configuration.join("stations")).expect("stations root");
        assert!(TendSettings::defaults(home.path()).stations_directory.ends_with(".config/tend/stations"));
    }

    #[test]
    fn settings_refuse_a_file_carrying_both_directory_keys() {
        assert!(serde_json::from_str::<TendSettings>(
            r#"{"contextsDirectory":"/contexts","stationsDirectory":"/stations"}"#,
        )
        .is_err());
    }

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
            "stationsDirectory": directory.join("stations"),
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
                "appearance": appearance, "stationsDirectory": "/stations",
            })).expect("decode existing appearance");
            assert_eq!(serde_json::to_value(decoded).unwrap()["appearance"], appearance);
        }
        for appearance in [serde_json::json!("auto"), serde_json::json!("System"), serde_json::json!(null), serde_json::json!(true)] {
            assert!(serde_json::from_value::<TendSettings>(serde_json::json!({
                "appearance": appearance, "stationsDirectory": "/stations",
            })).is_err());
        }
    }

    #[test]
    fn settings_require_unambiguous_absolute_paths() {
        let invalid = TendSettings {
            appearance: Default::default(),
            stations_directory: "/Users/brian/.config/tend/../other".into(),
            heartbeat: None,
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
            carry_roots: Vec::new(),
        };

        assert_eq!(
            validate_settings(&invalid),
            Err("Tend settings contain an invalid path.")
        );
    }

    #[test]
    fn a_heartbeat_is_kept_within_its_bounds_and_survives_a_form_without_it() {
        let decoded: TendSettings = serde_json::from_value(serde_json::json!({
            "stationsDirectory": "/stations", "heartbeat": { "intervalMs": 10000, "missesBeforeDead": 5 },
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
                "stationsDirectory": "/stations", "heartbeat": heartbeat,
            })).expect("decodes; validation refuses");
            assert_eq!(validate_settings(&invalid), Err(INVALID_HEARTBEAT_MESSAGE), "{heartbeat}");
        }
        let from_form: TendSettings = serde_json::from_value(serde_json::json!({
            "appearance": "light", "stationsDirectory": "/stations",
        })).unwrap();
        let merged = from_form.keeping_file_only_of(&decoded);
        assert_eq!(merged.heartbeat, decoded.heartbeat);
        assert_eq!(merged.appearance, TendAppearance::Light);
        let plain = TendSettings::defaults(std::path::Path::new("/home/x"));
        assert!(serde_json::to_value(plain).unwrap().get("heartbeat").is_none(), "absent stays absent on the wire");
    }

    #[test]
    fn carry_roots_round_trip_survive_a_form_without_them_and_must_be_absolute() {
        let decoded: TendSettings = serde_json::from_value(serde_json::json!({
            "stationsDirectory": "/stations", "carryRoots": ["/Users/me/dev/ai-sharing/brian-setup"],
        })).expect("carry roots decode");
        assert_eq!(decoded.carry_roots, vec!["/Users/me/dev/ai-sharing/brian-setup".to_string()]);
        assert_eq!(validate_settings(&decoded), Ok(()));
        let encoded = serde_json::to_value(&decoded).unwrap();
        assert_eq!(encoded["carryRoots"], serde_json::json!(["/Users/me/dev/ai-sharing/brian-setup"]));
        assert_eq!(serde_json::from_value::<TendSettings>(encoded).unwrap(), decoded);
        let from_form: TendSettings = serde_json::from_value(serde_json::json!({
            "appearance": "light", "stationsDirectory": "/stations",
        })).unwrap();
        assert_eq!(from_form.keeping_file_only_of(&decoded).carry_roots, decoded.carry_roots);
        let plain = TendSettings::defaults(std::path::Path::new("/home/x"));
        assert!(serde_json::to_value(plain).unwrap().get("carryRoots").is_none(), "absent stays absent on the wire");
        for root in ["relative/setup", "/Users/me/../other", " /Users/me/setup"] {
            let invalid: TendSettings = serde_json::from_value(serde_json::json!({
                "stationsDirectory": "/stations", "carryRoots": [root],
            })).expect("decodes; validation refuses");
            assert_eq!(validate_settings(&invalid), Err("Tend settings contain an invalid path."), "{root}");
        }
    }

    #[test]
    fn settings_reject_untrimmed_and_nul_paths() {
        for invalid_path in [
            " /Users/tester/stations",
            "/Users/tester/stations ",
            "/Users/tester/\0stations",
        ] {
            let settings = TendSettings {
                appearance: Default::default(),
                stations_directory: invalid_path.into(),
                heartbeat: None,
                repository_path: None,
                context_order: Default::default(),
                board_enabled: None,
                carry_roots: Vec::new(),
            };

            assert_eq!(
                validate_settings(&settings),
                Err("Tend settings contain an invalid path."),
                "accepted {invalid_path:?}",
            );
        }
    }

    #[test]
    fn settings_tolerate_and_shed_the_legacy_repository_path() {
        let decoded = serde_json::from_str::<TendSettings>(
            r#"{"stationsDirectory":"/stations","repositoryPath":"/repo"}"#,
        )
        .expect("a 0.1.10 settings file decodes");
        assert_eq!(decoded.repository_path.as_deref(), Some("/repo"));

        let encoded = serde_json::to_value(decoded).expect("serialize migrated settings");
        assert!(encoded.get("repositoryPath").is_none());
    }

    #[test]
    fn settings_decode_rejects_unknown_fields() {
        let decoded = serde_json::from_str::<TendSettings>(
            r#"{"stationsDirectory":"/stations","repositoryPath":"/repo","extra":true}"#,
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
        let stations_directory = directory.join("stations");
        let repository_path = directory.join("repository");
        fs::write(
            &path,
            serde_json::to_vec(&serde_json::json!({
                "stationsDirectory": stations_directory,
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
    fn settings_store_creates_and_repairs_the_default_stations_directory() {
        let directory = std::env::temp_dir().join(format!(
            "tend-native-settings-{}-{}",
            std::process::id(),
            std::thread::current().name().unwrap_or("test")
        ));
        let _ = fs::remove_dir_all(&directory);
        let defaults = TendSettings::defaults(&directory.join("home"));
        let stations_directory = PathBuf::from(&defaults.stations_directory);
        let store = SettingsStore::new(directory.join("settings.json"), defaults.clone());

        assert_eq!(store.load_or_create(), Ok(defaults.clone()));
        assert!(stations_directory.is_dir());

        fs::remove_dir_all(&stations_directory).expect("remove default stations directory");
        assert_eq!(store.load_or_create(), Ok(defaults));
        assert!(stations_directory.is_dir());

        fs::remove_dir_all(directory).expect("remove settings fixture");
    }

    #[test]
    fn settings_store_leaves_a_missing_custom_stations_directory_explicit() {
        let directory = std::env::temp_dir().join(format!(
            "tend-native-custom-settings-{}",
            std::process::id(),
        ));
        let _ = fs::remove_dir_all(&directory);
        let defaults = TendSettings::defaults(&directory.join("home"));
        let custom_stations_directory = directory.join("custom-stations");
        let custom = TendSettings {
            appearance: Default::default(),
            stations_directory: custom_stations_directory.to_string_lossy().into_owned(),
            heartbeat: None,
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
            carry_roots: Vec::new(),
        };
        let store = SettingsStore::new(directory.join("settings.json"), defaults);

        assert_eq!(store.save(&custom), Ok(()));
        assert_eq!(store.load_or_create(), Ok(custom));
        assert!(!custom_stations_directory.exists());

        fs::remove_dir_all(directory).expect("remove settings fixture");
    }

    #[test]
    fn settings_still_carrying_the_retired_board_flag_decode_and_a_save_drops_it() {
        let decoded = serde_json::from_str::<TendSettings>(
            r#"{"stationsDirectory":"/stations","boardEnabled":true}"#,
        )
        .expect("settings that still carry the retired board flag decode");
        assert_eq!(decoded.board_enabled, Some(true));
        let encoded = serde_json::to_value(&decoded).expect("serialize settings");
        assert!(encoded.get("boardEnabled").is_none());

        let never = serde_json::from_str::<TendSettings>(r#"{"stationsDirectory":"/stations"}"#)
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
