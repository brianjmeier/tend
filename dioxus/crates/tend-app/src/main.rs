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

    use tend_app::catalog::settings::install::InstallView;
    use tend_app::desktop::shell::{Launch, claim, desktop_config};
    use tend_app::desktop::{BUILD, Shell};
    use tend_app::options::{Options, UNDER_ENV};
    use tend_app::updater::{Channel, Updating};
    use tend_supervise::{Daemon, Supervisor};
    use tend_wire::stream::BuildId;
    use tend_world::{Build, World};

    tend_app::desktop::panics::keep_panic_words();
    let options = Options::parse(std::env::args().skip(1).collect(), std::env::var(UNDER_ENV).ok())?;
    let home = std::env::var_os("HOME").map(std::path::PathBuf::from).ok_or("HOME is not set")?;
    let exe = std::env::current_exe().map_err(|error| format!("this app's own path: {error}"))?;
    let program = exe.with_file_name("tend-daemon");
    let build = BuildId::parse(BUILD).map_err(|error| error.to_string())?;
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().map_err(|error| error.to_string())?;
    let world = World::real();
    let placement = options.placement(&Build::this());
    let (mut install, _) = runtime.block_on(placement.resolve(&home, world.files.as_ref()))?;
    let placed = match &placement {
        tend_world::Placement::Home => runtime.block_on(tend_world::Configured::read(world.files.as_ref(), &home)).map(InstallView::Configured)?,
        other => InstallView::Arguments(other.args()),
    };
    install.version = tend_update::version_of(env!("CARGO_PKG_VERSION")).ok_or("this build's version is not major.minor.patch")?;
    let channel = Channel::of(option_env!("TEND_UPDATE_FEED"), option_env!("TEND_UPDATE_KEY"));
    let (update_line, updating) = match Updating::resolve(channel, &exe, std::env::args().skip(1).collect()) {
        Ok(updating) => ("Looking for a newer Tend.".to_owned(), Some(updating)),
        Err(why) => (why, None),
    };
    std::fs::create_dir_all(install.data_dir.join("drafts")).map_err(|error| format!("{}: {error}", install.data_dir.display()))?;
    let Launch::First(arrivals) = runtime.block_on(claim(&install, world.files.as_ref())).map_err(|error| error.to_string())? else {
        return Ok(());
    };
    let config = runtime.block_on(desktop_config(&install, world.files.clone()));
    let layout = runtime.block_on(tend_app::windows::saved_layout(&install, world.files.as_ref()));
    let daemon = Daemon {
        program,
        args: placement.args(),
        build: BUILD.to_owned(),
        agents: home.join("Library/LaunchAgents"),
        domain: format!("gui/{}", rustix::process::getuid().as_raw()),
    };
    let shell = Shell {
        supervisor: Arc::new(Supervisor::new(install.clone(), daemon, world.clone())),
        install,
        home,
        placed,
        build,
        arrivals: Arc::new(Mutex::new(Some(arrivals))),
        layout,
        update_line,
        updating: Arc::new(Mutex::new(updating)),
    };
    let _entered = runtime.enter();
    dioxus::LaunchBuilder::desktop().with_cfg(config).with_context(options).with_context(world).with_context(shell).launch(tend_app::desktop::App);
    Ok(())
}

/// R1 on the phone: stands in the app's own folder, whose path no Unix socket address holds in full.
#[cfg(all(feature = "phone", not(feature = "desktop")))]
fn main() -> std::process::ExitCode {
    use tend_app::mobile::root::{App, Phone};
    use tend_app::options::UNDER_ENV;
    use tend_wire::stream::BuildId;
    use tend_world::World;

    let run = || -> Result<(), String> {
        let folder = std::env::var_os(UNDER_ENV).map(std::path::PathBuf::from).map_or_else(tend_app::mobile::root::app_folder, Ok)?;
        std::fs::create_dir_all(&folder).map_err(|error| format!("{}: {error}", folder.display()))?;
        std::env::set_current_dir(&folder).map_err(|error| format!("{}: {error}", folder.display()))?;
        let build = BuildId::parse(tend_app::mobile::root::BUILD).map_err(|error| error.to_string())?;
        let phone = Phone { folder, build, name: tend_app::mobile::root::device_name(), scanned: std::env::var(tend_app::mobile::root::SCANNED_ENV).ok() };
        let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().map_err(|error| error.to_string())?;
        let _entered = runtime.enter();
        dioxus::LaunchBuilder::mobile().with_cfg(tend_app::mobile::root::config()).with_context(World::real()).with_context(phone).launch(App);
        Ok(())
    };
    match run() {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("tend-app: {why}");
            std::process::ExitCode::from(2)
        }
    }
}

#[cfg(all(feature = "web", not(any(feature = "desktop", feature = "phone"))))]
fn main() {
    dioxus::launch(tend_app::fixture::App);
}

#[cfg(not(any(feature = "desktop", feature = "web", feature = "phone")))]
fn main() {
    eprintln!("tend-app: build with --features desktop (or web for component tests)");
    std::process::exit(2);
}
