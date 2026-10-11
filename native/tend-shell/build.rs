mod build_wry_source;

#[allow(clippy::expect_used, reason = "a build script has no caller to report to; failing the build is the report")]
fn main() {
    build_wry_source::verify();
    stamp_build_metadata();
    embed_mobile_app();
    tauri_build::try_build(tauri_build::Attributes::new().plugin(
        "pairing",
        tauri_build::InlinedPlugin::new().commands(&[
            "open_scanner",
            "take_pairing_invitation",
            "pairing_draft",
            "return_to_connection",
            "allow_connection",
            "sync_destinations",
            "mount_destinations",
            "forget_trust",
        ]),
    ))
    .expect("the native shell build configuration is valid");
}

fn stamp_build_metadata() {
    println!("cargo:rerun-if-env-changed=TEND_BUILD_METADATA");
    if let Ok(metadata) = std::env::var("TEND_BUILD_METADATA") {
        assert!(
            metadata.len() == 12 && metadata.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)),
            "TEND_BUILD_METADATA must be the source digest tooling/build/build-id.ts writes, not {metadata:?}"
        );
        println!("cargo:rustc-env=TEND_BUILD_METADATA={metadata}");
    }
}

fn embed_mobile_app() {
    use std::fmt::Write as _;
    use std::path::{Path, PathBuf};
    let output = PathBuf::from(std::env::var_os("OUT_DIR").expect("Cargo supplies OUT_DIR"));
    let target = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    println!("cargo:rerun-if-env-changed=TEND_EMBED_MOBILE_APP_FOR_TESTS");
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../apps/mobile/web/dist");
    let mut files = Vec::new();
    if matches!(target.as_str(), "android" | "ios") || std::env::var("TEND_EMBED_MOBILE_APP_FOR_TESTS").as_deref() == Ok("1") {
        println!("cargo:rerun-if-changed={}", root.display());
        assert!(std::fs::symlink_metadata(&root).is_ok_and(|entry| entry.is_dir() && !entry.file_type().is_symlink()), "build:mobile must produce a real dist directory before native packaging");
        fn collect(root: &Path, at: &Path, files: &mut Vec<(String, PathBuf)>) {
            for entry in std::fs::read_dir(at).expect("the mobile app must be built before native packaging") {
                let entry = entry.expect("read mobile app entry");
                let path = entry.path();
                let kind = entry.file_type().expect("mobile app entry type");
                assert!(!kind.is_symlink(), "the bundled mobile app cannot contain symlinks");
                if kind.is_dir() { collect(root, &path, files); }
                else if kind.is_file() {
                    let relative = path.strip_prefix(root).expect("mobile app path").to_str().expect("UTF-8 app path").replace('\\', "/");
                    files.push((format!("/{relative}"), path));
                }
            }
        }
        collect(&root, &root, &mut files);
        assert!(files.iter().any(|(path, _)| path == "/index.html"), "build:mobile must produce index.html before native packaging");
        let index = std::fs::read_to_string(root.join("index.html")).expect("read built mobile index");
        assert!(index.contains("type=\"module\"") && index.contains("assets/") && index.contains("</head>"), "build:mobile must complete its executable app bundle before native packaging");
    }
    files.sort_by(|left, right| left.0.cmp(&right.0));
    let mut generated = String::from("pub static TRUSTED_MOBILE_ASSETS: &[(&str, &[u8])] = &[\n");
    for (name, path) in files {
        println!("cargo:rerun-if-changed={}", path.display());
        writeln!(generated, "    ({name:?}, include_bytes!({:?})),", path.display().to_string()).expect("write generated app map");
    }
    generated.push_str("];\n");
    std::fs::write(output.join("trusted-mobile-app.rs"), generated).expect("write trusted app map");
}
