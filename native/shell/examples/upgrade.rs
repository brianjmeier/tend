// Only the host for Tauri's updater is headless. The windows and daemons run in desktop-upgrade.ts.
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use tend_window::update_stager::{Ran, Run};

fn fixture_run(run: Run, name: &str, proof: &str) -> Result<(Run, Arc<AtomicBool>), String> {
    if !name.starts_with("tend-upgrade-") || !name.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_".contains(&c)) {
        return Err("Expected a disposable unit name".into());
    }
    let unit = format!("{name}.service");
    let pid = match proof {
        "--systemd" => None,
        _ => Some(proof.parse::<u32>().ok().filter(|pid| *pid > 0).ok_or("Expected the fixture daemon PID")?),
    };
    let checked = Arc::new(AtomicBool::new(false));
    let observed = checked.clone();
    let execute: Run = Arc::new(move |program, args, bound| {
        if program != Path::new("systemctl") {
            return run(program, args, bound);
        }
        if args != ["--user", "show", "--no-pager", "--property=MainPID,Restart", "dev.tend.daemon.service"] {
            return Err("Only a user-service status read is allowed".into());
        }
        let status = if let Some(pid) = pid {
            Ran { success: true, stdout: format!("MainPID={pid}\nRestart=always\n"), stderr: String::new() }
        } else {
            let mut args = args.to_vec();
            args[4] = unit.clone();
            run(program, &args, bound)?
        };
        observed.store(status.success, Ordering::SeqCst);
        Ok(status)
    });
    Ok((execute, checked))
}

// The pinned Mac bootstrap predates this example. Compile its private backend
// unchanged alongside the driver, without adding a hook to the shipped window.
#[cfg(not(test))]
use tend_window::{builds, door, platform, update_checks, update_choice, update_hold, update_port, update_stager, updater};

#[cfg(not(test))]
pub mod host {
    include!("../src/updates.rs");

    pub(super) fn plugin<R: Runtime>(app: &AppHandle<R>, stager: Stager, door: Door) -> Result<PluginBackend<R>, String> {
        if let Some(reason) = unavailable_reason(app.config(), &stager.layout.executable) {
            return Err(reason);
        }
        let running_build_id = stager.layout.shape.own_build(&stager.layout.application)?;
        if running_build_id.split('+').next() != Some(app.package_info().version.to_string().as_str()) {
            return Err("The installed window has the wrong version".into());
        }
        let choice = Choice::in_folder(&stager.layout.data);
        Ok(PluginBackend { app: app.clone(), running_build_id, refreshed_from: None, stager: Ok(Arc::new(stager)), choice, releases: None, door, sleep: crate::update_checks::real_sleep() })
    }
}

#[cfg(not(test))]
fn temporary_signature(file: &str) -> Result<(), String> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let pair = minisign::KeyPair::generate_unencrypted_keypair().map_err(|e| e.to_string())?;
    let stream = std::fs::File::open(file).map_err(|e| e.to_string())?;
    let signature = minisign::sign(Some(&pair.pk), &pair.sk, stream, Some("Tend upgrade rehearsal"), None).map_err(|e| e.to_string())?;
    println!("{}", STANDARD.encode(pair.pk.to_box().map_err(|e| e.to_string())?.to_string()));
    println!("{}", STANDARD.encode(signature.into_string()));
    Ok(())
}

#[cfg(not(test))]
async fn install(root: &str, old: &str, new: &str, port: &str, key: &str, proof: &str) -> Result<(), String> {
    use door::Door;
    use update_stager::{Stager, layout_of, system_stage_io};
    use updater::{Backend, Hold};

    let root = Path::new(root).canonicalize().map_err(|e| e.to_string())?;
    let name = root.file_name().and_then(|name| name.to_str()).ok_or("Invalid fixture directory")?;
    let temporary = Path::new("/tmp").canonicalize().map_err(|e| e.to_string())?;
    if root.parent() != Some(temporary.as_path()) || !root.join("disposable").is_file() {
        return Err("This probe only updates a disposable fixture.".into());
    }
    let data = root.join("data");
    let relative = if cfg!(target_os = "macos") { "Tend.app/Contents/MacOS/tend-window" } else { "Tend/bin/tend-window" };
    let executable = root.join(relative);
    if executable.canonicalize().map_err(|e| e.to_string())? != executable || data.canonicalize().map_err(|e| e.to_string())? != data {
        return Err("The upgrade target cannot be a link".into());
    }
    let layout = platform::self_updating(layout_of(&data, Ok(executable))?)?;
    let door = Door { socket: data.join("daemon.sock"), credential: data.join("credentials/app") };
    let mut io = system_stage_io(door.socket.clone());
    let (run, inspected) = fixture_run(io.run, name, proof)?;
    io.run = run;
    let stager = Stager::new(layout, io);
    let port = port.parse::<u16>().map_err(|e| e.to_string())?;
    let mut context = tauri::test::mock_context(tauri::test::noop_assets());
    context.package_info_mut().version = semver::Version::parse(old).map_err(|e| e.to_string())?;
    context.config_mut().version = Some(old.into());
    context.config_mut().plugins.0.insert("updater".into(), serde_json::json!({
        "pubkey":key, "endpoints":[format!("http://127.0.0.1:{port}/latest.json")], "dangerousInsecureTransportProtocol":true
    }));
    let app = tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(context).map_err(|e| e.to_string())?;
    let backend = host::plugin(app.handle(), stager, door)?;
    let checked = backend.check().await?.ok_or("No newer update was offered")?;
    if cfg!(target_os = "linux") && !inspected.load(Ordering::SeqCst) {
        return Err("The updater did not check the service before download".into());
    }
    if checked.build.id != new || checked.build.untested {
        return Err("Update manifest and candidate identity differ".into());
    }
    let artifact = Arc::new(checked.artifact);
    let build = checked.build;
    let download = backend.download(artifact.clone(), build.clone(), Arc::new(|_, _| {})).await?;
    backend.stage(build.clone(), download.clone(), updater::Port::OnSdkRefusal).await.map_err(|e| format!("Stage: {e:?}"))?;
    let permit = backend.prepare_install(Hold::WhenIdle, Arc::new(|_| {})).await.map_err(|e| format!("Hold: {e:?}"))?;
    inspected.store(false, Ordering::SeqCst);
    let permit = backend.install(artifact, build, download, permit).await.map_err(|e| format!("Install: {e:?}"))?;
    backend.commit_install(&permit).await?;
    if cfg!(target_os = "linux") && !inspected.load(Ordering::SeqCst) {
        return Err("The updater did not recheck the service at installation".into());
    }
    Ok(())
}

#[cfg(not(test))]
fn main() -> Result<(), String> {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    match args.as_slice() {
        [verb, file] if verb == "sign-fixture" => temporary_signature(file),
        [root, old, new, port, key, proof] => tauri::async_runtime::block_on(install(root, old, new, port, key, proof)),
        _ => Err("Expected a disposable root, old version, new build, loopback port, verification key and supervisor".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn supervisor_query() -> Vec<String> {
        ["--user", "show", "--no-pager", "--property=MainPID,Restart", "dev.tend.daemon.service"].map(String::from).to_vec()
    }

    #[test]
    fn systemd_reads_only_the_disposable_unit_and_never_fakes_a_missing_manager() {
        let run: Run = Arc::new(|program, args, bound| {
            assert_eq!(program, Path::new("systemctl"));
            assert_eq!(args, ["--user", "show", "--no-pager", "--property=MainPID,Restart", "tend-upgrade-example.service"]);
            assert_eq!(bound, Duration::from_secs(3));
            Err("manager unavailable".into())
        });
        let (query, checked) = fixture_run(run, "tend-upgrade-example", "--systemd").unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(query(Path::new("systemctl"), &supervisor_query(), Duration::from_secs(3)).unwrap_err(), "manager unavailable");
        assert!(query(Path::new("systemctl"), &["stop".into()], Duration::ZERO).is_err());
        assert!(!checked.load(Ordering::SeqCst));
    }

    #[test]
    fn a_container_supplies_only_its_own_supervisor_status() {
        let run: Run = Arc::new(|_, _, _| Err("real process".into()));
        let (query, checked) = fixture_run(run.clone(), "tend-upgrade-example", "123").unwrap_or_else(|e| panic!("{e}"));
        let status = query(Path::new("systemctl"), &supervisor_query(), Duration::ZERO).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(status.stdout, "MainPID=123\nRestart=always\n");
        assert!(checked.swap(false, Ordering::SeqCst));
        assert_eq!(query(Path::new("tend-daemon"), &[], Duration::ZERO).unwrap_err(), "real process");
        assert!(!checked.load(Ordering::SeqCst));
        for proof in ["", "0", "dev.tend.daemon.service"] {
            assert!(fixture_run(run.clone(), "tend-upgrade-example", proof).is_err());
        }
        assert!(fixture_run(run, "dev.tend.daemon", "--systemd").is_err());
    }
}
