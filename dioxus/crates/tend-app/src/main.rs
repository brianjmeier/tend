#[cfg(feature = "desktop")]
fn main() -> std::process::ExitCode {
    match desktop() {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("tend-app: {why}");
            std::process::ExitCode::from(2)
        }
    }
}

/// R1 on the desktop: one app per install (a later launch brings the first forward and ends), the
/// window from A6's config, and the daemon of this build reached through N1 by the root's `connect`.
#[cfg(feature = "desktop")]
fn desktop() -> Result<(), String> {
    use std::sync::{Arc, Mutex};

    use tend_app::desktop::shell::{Launch, claim, desktop_config};
    use tend_app::desktop::{BUILD, Shell};
    use tend_app::options::{Options, UNDER_ENV};
    use tend_supervise::{Daemon, Supervisor};
    use tend_wire::stream::BuildId;
    use tend_world::{Install, World};

    tend_app::desktop::panics::keep_panic_words();
    let options = Options::parse(std::env::args().skip(1).collect(), std::env::var(UNDER_ENV).ok())?;
    let home = std::env::var_os("HOME").map(std::path::PathBuf::from).ok_or("HOME is not set")?;
    let program = std::env::current_exe().map_err(|error| format!("this app's own path: {error}"))?.with_file_name("tend-daemon");
    let build = BuildId::parse(BUILD).map_err(|error| error.to_string())?;
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().map_err(|error| error.to_string())?;
    let world = World::real();
    let install = Install::under(&options.under);
    std::fs::create_dir_all(install.data_dir.join("drafts")).map_err(|error| format!("{}: {error}", install.data_dir.display()))?;
    let Launch::First(arrivals) = runtime.block_on(claim(&install, world.files.as_ref())).map_err(|error| error.to_string())? else {
        return Ok(());
    };
    let config = runtime.block_on(desktop_config(&install, world.files.clone()));
    let layout = runtime.block_on(tend_app::windows::saved_layout(&install, world.files.as_ref()));
    let daemon = Daemon {
        program,
        args: vec!["--under".to_owned(), options.under.display().to_string()],
        build: BUILD.to_owned(),
        agents: home.join("Library/LaunchAgents"),
        domain: format!("gui/{}", rustix::process::getuid().as_raw()),
    };
    let shell = Shell {
        supervisor: Arc::new(Supervisor::new(install.clone(), daemon, world.clone())),
        install,
        build,
        arrivals: Arc::new(Mutex::new(Some(arrivals))),
        layout,
    };
    let _entered = runtime.enter();
    dioxus::LaunchBuilder::desktop().with_cfg(config).with_context(options).with_context(world).with_context(shell).launch(tend_app::desktop::App);
    Ok(())
}

#[cfg(all(feature = "web", not(feature = "desktop")))]
fn main() {
    dioxus::launch(tend_app::fixture::App);
}

#[cfg(not(any(feature = "desktop", feature = "web")))]
fn main() {
    eprintln!("tend-app: build with --features desktop (or web for component tests)");
    std::process::exit(2);
}
