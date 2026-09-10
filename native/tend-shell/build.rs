#[allow(clippy::expect_used, reason = "a build script has no caller to report to; failing the build is the report")]
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().plugin(
        "pairing",
        tauri_build::InlinedPlugin::new().commands(&[
            "open_scanner",
            "open_code",
            "pairing_draft",
            "return_to_connection",
            "allow_connection",
        ]),
    ))
    .expect("the native shell build configuration is valid");
}
