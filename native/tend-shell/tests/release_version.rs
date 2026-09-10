#![allow(clippy::unwrap_used, clippy::expect_used, clippy::let_underscore_must_use, reason = "an integration test reports by panicking; its helpers are test code the crate-wide test allowance does not reach")]

use std::path::Path;
use tauri::utils::{
    config::{Config, parse::read_from},
    platform::Target,
};

fn config(target: Target) -> Config {
    let (value, _) = read_from(target, Path::new(env!("CARGO_MANIFEST_DIR"))).unwrap();
    serde_json::from_value(value).unwrap()
}

#[test]
fn mobile_marketing_versions_are_numeric_while_desktop_keeps_the_public_identity() {
    let public = env!("CARGO_PKG_VERSION");
    let numeric = public.split(['-', '+']).next().unwrap();
    assert_eq!(config(Target::MacOS).version.as_deref(), Some(public));
    for target in [Target::Android, Target::Ios] {
        assert_eq!(config(target).version.as_deref(), Some(numeric));
    }
}

#[test]
fn the_alpha_reset_still_updates_the_previous_mobile_installations() {
    // The last pre-alpha APK shipped as versionCode 1096. Build counters must
    // continue increasing independently of the new public 0.0.1 release line.
    let android = config(Target::Android);
    let ios = config(Target::Ios);
    let code = android
        .bundle
        .android
        .version_code
        .expect("explicit Android build counter");
    assert!(code > 1096 && code <= 2_100_000_000);
    assert!(
        !android.bundle.android.auto_increment_version_code,
        "the committed release counter must not depend on an ignored local build tree"
    );
    assert_eq!(
        ios.bundle.ios.bundle_version.as_deref(),
        Some(code.to_string().as_str())
    );
    assert_eq!(android.identifier, "dev.michiadas.tend.mobile");
    assert_eq!(ios.identifier, android.identifier);
}
