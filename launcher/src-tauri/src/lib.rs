//! The Tend mobile shell: one webview that opens the launcher page bundled
//! here, which then navigates itself to the Mac daemon's phone app. The shell
//! owns one native ability — the camera, so the launcher can read the
//! desktop's pairing QR — and nothing else: no commands, no state beyond the
//! webview's.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    builder
        .run(tauri::generate_context!())
        .expect("the Tend mobile shell could not start");
}
