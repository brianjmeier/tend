//! The real app in a window nobody sees, for an agent to read and press: the page answers the script
//! it finds at `<under>/drive/eval.js` in `eval.out` beside it, and the window's number, printed at
//! launch, is what `screencapture -x -l<number>` takes its real pixels from. Never shipped: it is an
//! example of this crate, and the app's own window keeps WebKit's occlusion detection.

#[path = "../tests/unseen/mod.rs"]
mod unseen;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use dioxus::desktop::tao::platform::macos::WindowExtMacOS;
use dioxus::prelude::*;
use objc2_app_kit::NSWindow;
use tend_app::desktop::shell::{Launch, claim, desktop_config};
use tend_app::desktop::{App, BUILD, Shell};
use tend_app::options::{Options, UNDER_ENV};
use tend_supervise::{Daemon, Supervisor};
use tend_wire::stream::BuildId;
use tend_world::{Install, World};

const LOOK_EVERY: Duration = Duration::from_millis(300);

/// Answers each script that lands in `folder` for as long as the app runs.
async fn drive(world: World, folder: PathBuf) {
    let (script, answer) = (folder.join("eval.js"), folder.join("eval.out"));
    loop {
        world.timers.sleep_until(world.clock.now() + LOOK_EVERY).await;
        if let Ok(bytes) = world.files.read(&script).await
            && world.files.remove(&script).await.is_ok()
        {
            let answered = tend_app::question::ask::<serde_json::Value>(&String::from_utf8_lossy(&bytes)).await;
            let words = answered.map_or_else(|error| format!("the script failed: {error}"), |value| value.to_string());
            if let Err(error) = world.files.write_atomic(&answer, words.into_bytes().into()).await {
                eprintln!("the answer did not land: {error}");
            }
        }
    }
}

#[component]
fn Driven() -> Element {
    use_hook(|| {
        unseen::keep_running();
        // SAFETY: `ns_window` is this live window's NSWindow, on the main thread that runs the root.
        let number = unsafe { &*dioxus::desktop::window().window.ns_window().cast::<NSWindow>() }.windowNumber();
        println!("WINDOW {number}");
    });
    let world = use_context::<World>();
    let folder = use_context::<Shell>().install.data_dir.join("drive");
    use_future(move || drive(world.clone(), folder.clone()));
    rsx! { App {} }
}

fn main() -> Result<(), String> {
    let options = Options::parse(std::env::args().skip(1).collect(), std::env::var(UNDER_ENV).ok())?;
    let home = std::env::var_os("HOME").map(PathBuf::from).ok_or("HOME is not set")?;
    let program = std::env::current_exe().map_err(|error| format!("this example's own path: {error}"))?;
    let program = program.parent().and_then(|examples| examples.parent()).ok_or("no build folder above this example")?.join("tend-daemon");
    let build = BuildId::parse(BUILD).map_err(|error| error.to_string())?;
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().map_err(|error| error.to_string())?;
    let world = World::real();
    let under = options.under.clone().ok_or("the driven window runs only on a folder it is given (--under)")?;
    let install = Install::under(&under);
    for folder in ["drafts", "drive"] {
        std::fs::create_dir_all(install.data_dir.join(folder)).map_err(|error| format!("{}: {error}", install.data_dir.display()))?;
    }
    let Launch::First(arrivals) = runtime.block_on(claim(&install, world.files.as_ref())).map_err(|error| error.to_string())? else {
        return Err("another app holds this folder".to_owned());
    };
    let config = runtime.block_on(desktop_config(&install, world.files.clone()));
    let layout = runtime.block_on(tend_app::windows::saved_layout(&install, world.files.as_ref()));
    let daemon = Daemon {
        program,
        args: vec!["--under".to_owned(), under.display().to_string()],
        build: BUILD.to_owned(),
        agents: home.join("Library/LaunchAgents"),
        domain: format!("gui/{}", rustix::process::getuid().as_raw()),
    };
    let placed =
        runtime.block_on(tend_world::Configured::read(world.files.as_ref(), &under)).map(tend_app::catalog::settings::install::InstallView::Configured)?;
    let shell = Shell {
        supervisor: Arc::new(Supervisor::new(install.clone(), daemon, world.clone())),
        install,
        home: under.clone(),
        placed,
        build,
        arrivals: Arc::new(Mutex::new(Some(arrivals))),
        layout,
        update_line: tend_app::catalog::settings::updates::NO_CHANNEL.to_owned(),
        updating: Arc::new(Mutex::new(None)),
    };
    let _entered = runtime.enter();
    dioxus::LaunchBuilder::desktop().with_cfg(unseen::unseen(config)).with_context(options).with_context(world).with_context(shell).launch(Driven);
    Ok(())
}
