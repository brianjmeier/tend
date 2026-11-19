#[allow(clippy::expect_used, reason = "a build script has no caller to report to; failing the build is the report")]
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "daemon_call",
        "daemon_stream",
        "daemon_stream_stop",
        "open_outside",
        "open_machine_file",
        "notify",
        "own_window",
        "reveal_download",
    ])))
    .expect("the window's build configuration is valid");
}
