//! `cargo xtask release`: the Rust app's release, as N3's updater reads it. Each step is a function
//! over what it is handed, so its tests run it without a build; `main.rs` builds the programs, reads
//! the key and writes the folder. Nothing here uploads, tags or publishes.
//!
//! A release is `Tend-<version>.app.tar.gz` (one `Tend.app` folder, its programs' x bits kept), its
//! minisign signature, prehashed, whose trusted comment names the timestamp, file, version, floor
//! and SHA-256, and the feed `latest.json` naming the artifact's URL and that signature.

use std::io::Write as _;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use sha2::{Digest, Sha256};

/// The programs a bundle runs, each built by `cargo build --release`.
pub const PROGRAMS: [&str; 3] = ["tend-app", "tend-daemon", "tend-helper"];
/// The crates whose package version names the build: the app's `BUILD` and the daemon's build id.
pub const STAMPED: [&str; 2] = ["crates/tend-app/Cargo.toml", "crates/tend-daemon/Cargo.toml"];
pub const FEED: &str = "latest.json";

/// A `major.minor.patch` version, as N3 reads one.
pub fn version(text: &str) -> Result<[u32; 3], String> {
    let parts: Vec<_> = text.split('.').map(str::parse::<u32>).collect();
    match parts.as_slice() {
        [Ok(major), Ok(minor), Ok(patch)] => Ok([*major, *minor, *patch]),
        _ => Err(format!("{text} is not major.minor.patch")),
    }
}

/// A manifest whose `[package]` version is `version`; refused unless it names exactly one.
pub fn stamp(manifest: &str, version: &str) -> Result<String, String> {
    let named = manifest.lines().filter(|line| line.starts_with("version = ")).count();
    if named != 1 {
        return Err(format!("the manifest names {named} package versions, not one"));
    }
    let stamped: Vec<String> =
        manifest.lines().map(|line| if line.starts_with("version = ") { format!("version = \"{version}\"") } else { line.to_owned() }).collect();
    Ok(stamped.join("\n") + "\n")
}

pub fn artifact_name(version: &str) -> String {
    format!("Tend-{version}.app.tar.gz")
}

/// The bundle's `Info.plist`: the version N3 reads back, the identity `Install` uses.
pub fn info_plist(version: &str) -> String {
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Tend</string>
  <key>CFBundleIdentifier</key><string>dev.tend</string>
  <key>CFBundleExecutable</key><string>tend-app</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>{version}</string>
  <key>CFBundleVersion</key><string>{version}</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSCameraUsageDescription</key><string>Tend reads the pairing code your computer shows.</string>
</dict>
</plist>
"#
    )
}

/// `Tend.app` packed as a `.tar.gz`: its `Info.plist` and each program under `Contents/MacOS`,
/// runnable. Times and owners are zero, so the same programs pack to the same bytes.
///
/// # Errors
/// When the archive cannot be written.
pub fn archive(version: &str, programs: &[(&str, Vec<u8>)]) -> Result<Vec<u8>, String> {
    let fault = |error: std::io::Error| error.to_string();
    let mut tar = tar::Builder::new(flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default()));
    for folder in ["Tend.app/", "Tend.app/Contents/", "Tend.app/Contents/MacOS/"] {
        tar.append(&header(tar::EntryType::Directory, folder, 0, 0o755)?, std::io::empty()).map_err(fault)?;
    }
    let plist = info_plist(version);
    tar.append(&header(tar::EntryType::Regular, "Tend.app/Contents/Info.plist", plist.len(), 0o644)?, plist.as_bytes()).map_err(fault)?;
    for (name, bytes) in programs {
        let path = format!("Tend.app/Contents/MacOS/{name}");
        tar.append(&header(tar::EntryType::Regular, &path, bytes.len(), 0o755)?, bytes.as_slice()).map_err(fault)?;
    }
    let mut gz = tar.into_inner().map_err(fault)?;
    gz.flush().map_err(fault)?;
    gz.finish().map_err(fault)
}

fn header(kind: tar::EntryType, path: &str, size: usize, mode: u32) -> Result<tar::Header, String> {
    let mut header = tar::Header::new_gnu();
    header.set_entry_type(kind);
    header.set_path(path).map_err(|error| error.to_string())?;
    header.set_size(u64::try_from(size).map_err(|error| error.to_string())?);
    header.set_mode(mode);
    header.set_mtime(0);
    header.set_cksum();
    Ok(header)
}

pub fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|byte| format!("{byte:02x}")).collect()
}

/// What the signature vouches for, as N3 reads it back.
pub fn trusted_comment(timestamp: u64, file: &str, version: &str, floor: &str, sha256: &str) -> String {
    format!("timestamp:{timestamp}\tfile:{file}\tversion:{version}\tfloor:{floor}\tsha256:{sha256}")
}

/// The artifact's signature as N3's `MinisignKey` reads one: the base64 of the minisign file.
///
/// # Errors
/// When minisign cannot sign.
pub fn sign(key: &minisign::SecretKey, artifact: &[u8], comment: &str) -> Result<String, String> {
    let signed = minisign::sign(None, key, artifact, Some(comment), Some("signature from the Tend release key")).map_err(|error| error.to_string())?;
    Ok(STANDARD.encode(signed.into_string()))
}

/// The public key as releases compile it in (`TEND_UPDATE_KEY`): the base64 of the minisign file.
///
/// # Errors
/// When the key cannot be written as a minisign file.
pub fn public_key(key: &minisign::PublicKey) -> Result<String, String> {
    Ok(STANDARD.encode(key.to_box().map_err(|error| error.to_string())?.into_string()))
}

/// The feed N3 reads: where the artifact is, and its signature. Nothing else, as N3 refuses more.
pub fn feed(base_url: &str, file: &str, signature: &str) -> String {
    serde_json::json!({ "url": format!("{}/{file}", base_url.trim_end_matches('/')), "signature": signature }).to_string()
}
