fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().plugin(
        "pairing",
        tauri_build::InlinedPlugin::new().commands(&[
            "open_scanner",
            "scanner_context",
            "return_to_connection",
            "allow_connection",
        ]),
    ))
    .expect("the native shell build configuration is valid");
}
