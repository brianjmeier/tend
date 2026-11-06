//! `cargo xtask release`'s steps, proven against the reader they write for: N3's `UpdateCore` and
//! its minisign key take what they pack, sign and list.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::sync::Arc;

use tend_update::{MinisignKey, UpdateCore};
use tend_world::{Bytes, FakeWorld, HttpResponse, Install, Method, Version};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixListener;
use tokio::task::JoinHandle;
use xtask::release::{
    Keychain, RELEASE_KEY_SERVICE, archive, artifact_base, artifact_name, feed, feed_url, public_key, release_key, sha256, sign, stamp, trusted_comment,
    update_key, version,
};

const BASE: &str = "https://releases.example/tend";

/// A daemon on `socket` whose health names `build`.
fn daemon(socket: &Path, build: &str) -> JoinHandle<()> {
    let _ = std::fs::remove_file(socket);
    let listener = UnixListener::bind(socket).unwrap();
    let body = format!(r#"{{"protocolVersion":1,"daemonInstanceId":"one","buildId":"{build}","status":"ready"}}"#);
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let mut head = Vec::new();
            let mut byte = [0u8; 1];
            while !head.ends_with(b"\r\n\r\n") && stream.read(&mut byte).await.unwrap_or(0) == 1 {
                head.push(byte[0]);
            }
            let reply = format!("HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
            let _ = stream.write_all(reply.as_bytes()).await;
        }
    })
}

fn ok(body: impl Into<Bytes>) -> Result<HttpResponse, tend_world::HttpFault> {
    Ok(HttpResponse { status: 200, headers: Vec::new(), body: body.into() })
}

fn programs() -> Vec<(&'static str, Vec<u8>)> {
    vec![("tend-app", b"app 0.2.0".to_vec()), ("tend-daemon", b"daemon 0.2.0".to_vec()), ("tend-helper", b"helper 0.2.0".to_vec())]
}

// traces: N3 keep "The release tooling is cargo xtask release, which writes a release only into a local folder"
#[tokio::test(flavor = "multi_thread")]
async fn a_release_packed_signed_and_listed_is_offered_and_staged_by_the_updater_with_its_programs_runnable() {
    let keys = minisign::KeyPair::generate_unencrypted_keypair().unwrap();
    let artifact = archive("0.2.0", &programs()).unwrap();
    let name = artifact_name("0.2.0");
    let signature = sign(&keys.sk, &artifact, &trusted_comment(1_767_600_000, &name, "0.2.0", "0.1.0", &sha256(&artifact))).unwrap();
    let listed = feed(&format!("{BASE}/"), &name, &signature);

    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    let install = Install::under(dir.path());
    let _daemon = daemon(&install.socket, "tend-daemon-0.1.0");
    w.http.respond(Method::Get, format!("{BASE}/latest.json"), ok(listed));
    w.http.respond(Method::Get, format!("{BASE}/{name}"), ok(artifact));
    let key = MinisignKey::new(&public_key(&keys.pk).unwrap()).unwrap();
    let core = UpdateCore::new(w.world.clone(), install, format!("{BASE}/latest.json"), PathBuf::from("/Applications/Tend.app"), Arc::new(key));

    let release = core.check().await.unwrap().expect("the release is newer than 0.1.0");
    let staged = core.stage(&release).await.unwrap();

    assert_eq!(staged.version, Version { major: 0, minor: 2, patch: 0 });
    for (program, bytes) in programs() {
        let at = staged.dir.join("Contents/MacOS").join(program);
        assert_eq!(w.world.files.read(&at).await.unwrap().to_vec(), bytes);
        assert!(w.world.files.is_program(&at).await.unwrap(), "{program} cannot run");
    }
}

#[test]
fn a_release_signed_by_another_key_is_never_the_apps() {
    let (ours, theirs) = (minisign::KeyPair::generate_unencrypted_keypair().unwrap(), minisign::KeyPair::generate_unencrypted_keypair().unwrap());
    let artifact = archive("0.2.0", &programs()).unwrap();
    let signature = sign(&theirs.sk, &artifact, &trusted_comment(1, "x", "0.2.0", "0.1.0", &sha256(&artifact))).unwrap();

    let key = MinisignKey::new(&public_key(&ours.pk).unwrap()).unwrap();

    assert_eq!(tend_update::Verify::verify(&key, &artifact, &signature), None);
}

#[test]
fn the_same_programs_pack_to_the_same_bytes() {
    assert_eq!(archive("0.2.0", &programs()).unwrap(), archive("0.2.0", &programs()).unwrap());
    assert_ne!(archive("0.2.0", &programs()).unwrap(), archive("0.2.1", &programs()).unwrap());
}

#[test]
fn a_manifest_takes_the_release_version_only_where_it_names_one() {
    let manifest = "[package]\nname = \"tend-daemon\"\nversion = \"0.0.0\"\nedition.workspace = true\n";

    assert_eq!(stamp(manifest, "0.2.0").unwrap(), "[package]\nname = \"tend-daemon\"\nversion = \"0.2.0\"\nedition.workspace = true\n");
    assert!(stamp("[package]\nname = \"x\"\nversion.workspace = true\n", "0.2.0").is_err());
    assert_eq!(version("0.2.0"), Ok([0, 2, 0]));
    assert_eq!(version("0.2.0-rc1"), Ok([0, 2, 0]));
    assert!(version("0.2").is_err() && version("v0.2.0").is_err() && version("0.2.0-").is_err() && version("0.2.0-r c1").is_err());
}

/// A Keychain holding one password, which notes each service it is asked for.
struct FakeKeychain {
    password: &'static str,
    asked: std::sync::Mutex<Vec<String>>,
}

impl Keychain for FakeKeychain {
    fn password(&self, service: &str) -> Result<String, String> {
        self.asked.lock().unwrap().push(service.to_owned());
        Ok(self.password.to_owned())
    }
}

fn keychain(password: &'static str) -> FakeKeychain {
    FakeKeychain { password, asked: std::sync::Mutex::new(Vec::new()) }
}

fn encrypted(password: &str) -> (String, String) {
    let keys = minisign::KeyPair::generate_encrypted_keypair(Some(password.to_owned())).unwrap();
    (keys.sk.to_box(None).unwrap().into_string(), keys.pk.to_base64())
}

#[test]
fn the_compiled_in_update_key_is_the_release_key_and_the_app_reads_it() {
    let compiled = update_key().unwrap();

    assert!(MinisignKey::new(&compiled).is_ok());
    let text = String::from_utf8(base64::Engine::decode(&base64::engine::general_purpose::STANDARD, &compiled).unwrap()).unwrap();
    assert!(text.contains("RWQaQpBkG0dSx4evGblu5rOq91Lt8y1TVzhdmtlGYt73FiYVY7b+2S1/"), "{text}");
}

#[test]
fn the_secret_key_opens_with_the_password_the_keychain_holds_for_the_release_service() {
    let (secret, public) = encrypted("correct horse");
    let kc = keychain("correct horse");

    let keys = release_key(&secret, &kc, &public).unwrap();

    assert_eq!(keys.pk.to_base64(), public);
    assert_eq!(*kc.asked.lock().unwrap(), vec![RELEASE_KEY_SERVICE.to_owned()]);
    assert_eq!(RELEASE_KEY_SERVICE, "dev.tend.release.minisign");
}

#[test]
fn a_wrong_keychain_password_is_refused_and_never_named() {
    let (secret, public) = encrypted("correct horse");

    let refused = release_key(&secret, &keychain("battery staple"), &public).err().unwrap();

    assert!(!refused.contains("battery staple") && !refused.contains("correct horse"), "{refused}");
}

#[test]
fn a_secret_key_that_is_not_the_compiled_in_key_signs_nothing() {
    let (secret, _) = encrypted("pw");
    let (_, other) = encrypted("pw");

    let refused = release_key(&secret, &keychain("pw"), &other).err().unwrap();

    assert!(refused.contains("not the release key"), "{refused}");
}

#[test]
fn releases_live_on_github_under_rust_tags_with_the_feed_on_rust_latest() {
    assert_eq!(feed_url(), "https://github.com/brianjmeier/tend/releases/download/rust-latest/latest.json");
    assert_eq!(artifact_base("0.2.0-rc1"), "https://github.com/brianjmeier/tend/releases/download/rust-v0.2.0-rc1");
}
