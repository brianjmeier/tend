// Only the host for Tauri's updater is headless. The two desktop windows and their daemons run in desktop-upgrade.py.
use base64::{Engine, engine::general_purpose::STANDARD};
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tauri_plugin_updater::UpdaterExt;
use tend_window::door::Door;
use tend_window::update_hold::{HOLD_KEEPALIVE, hold_when_idle};
use tend_window::update_stager::{Stager, layout_of, system_stage_io};
use tend_window::updater::{Build, Hold};

fn temporary_signature(file: &str) -> Result<(), String> {
    let pair = minisign::KeyPair::generate_unencrypted_keypair().map_err(|e| e.to_string())?;
    let stream = fs::File::open(file).map_err(|e| e.to_string())?;
    let signature = minisign::sign(Some(&pair.pk), &pair.sk, stream, Some("Tend upgrade rehearsal"), None).map_err(|e| e.to_string())?;
    println!("{}", STANDARD.encode(pair.pk.to_box().map_err(|e| e.to_string())?.to_string()));
    println!("{}", STANDARD.encode(signature.into_string()));
    Ok(())
}

async fn install(root: &str, old: &str, new: &str, port: &str, key: &str) -> Result<(), String> {
    let root = PathBuf::from(root).canonicalize().map_err(|e| e.to_string())?;
    if !root.file_name().is_some_and(|name| name.to_string_lossy().starts_with("tend-upgrade-")) || !root.join("disposable").is_file() {
        return Err("This probe only updates a disposable fixture.".into());
    }
    let data = root.join("data");
    let relative = if cfg!(target_os = "macos") { "Tend.app/Contents/MacOS/tend-window" } else { "Tend/bin/tend-window" };
    let executable = root.join(relative);
    if executable.canonicalize().map_err(|e| e.to_string())? != executable {
        return Err("The upgrade target cannot be a link".into());
    }
    let layout = tend_window::platform::self_updating(layout_of(&data, Ok(executable.clone()))?)?;
    let door = Door { socket: data.join("daemon.sock"), credential: data.join("credentials/app") };
    let stager = Stager::new(layout, system_stage_io(door.socket.clone()));
    let port = port.parse::<u16>().map_err(|e| e.to_string())?;
    let mut context = tauri::test::mock_context(tauri::test::noop_assets());
    context.package_info_mut().version = semver::Version::parse(old).map_err(|e| e.to_string())?;
    context.config_mut().version = Some(old.into());
    context.config_mut().plugins.0.insert("updater".into(), serde_json::json!({
        "pubkey":key, "endpoints":[format!("http://127.0.0.1:{port}/latest.json")], "dangerousInsecureTransportProtocol":true
    }));
    let app = tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(context).map_err(|e| e.to_string())?;
    let updater = app.updater_builder().timeout(Duration::from_secs(180)).executable_path(executable).build().map_err(|e| e.to_string())?;
    let update = updater.check().await.map_err(|e| e.to_string())?.ok_or("No newer update was offered")?;
    let build = Build { id: new.to_owned(), untested: false };
    if update.body.as_deref() != Some(new) || new.split('+').next() != Some(update.version.as_str()) {
        return Err("Update manifest and candidate identity differ".into());
    }
    let verified = update.download(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    let download = stager.write_download(&build, &update.version, &verified)?;
    drop(verified);
    stager.stage(&build, &download).map_err(|e| format!("Stage: {e:?}"))?;
    let permit = hold_when_idle(door, Hold::WhenIdle, HOLD_KEEPALIVE, Arc::new(|_| {})).await.map_err(|e| format!("Hold: {e:?}"))?;
    stager.install(&build, &download, |bytes| update.install(bytes).map_err(|e| e.to_string())).map_err(|e| format!("Install: {e:?}"))?;
    permit.commit().await?;
    drop(permit);
    Ok(())
}

fn main() -> Result<(), String> {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    match args.as_slice() {
        [verb, file] if verb == "sign-fixture" => temporary_signature(file),
        [root, old, new, port, key] => tauri::async_runtime::block_on(install(root, old, new, port, key)),
        _ => Err("Expected a disposable root, old version, new build, loopback port and verification key".into()),
    }
}
