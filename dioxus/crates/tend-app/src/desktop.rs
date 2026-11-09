//! The desktop app: its shell around the board and its hold on the daemon (A6), its live adapters,
//! and R1's root.

#[cfg(feature = "desktop")]
pub mod camera;
pub mod daemon;
pub mod live;
#[cfg(feature = "desktop")]
mod open_windows;
pub mod panics;
pub mod roots;
pub mod shell;
pub mod standing;

#[cfg(feature = "desktop")]
pub use root::{App, BUILD, Shell};

/// Whether the self-check's read of the page shows `words` among the turns and more
/// `answers` (agent turns) than the `before` counted at Send: the person's own row is never the answer.
pub fn answered(rendered: &serde_json::Value, words: &str, before: u64) -> bool {
    let said = rendered["said"].as_array().is_some_and(|turns| turns.iter().any(|turn| turn.as_str().is_some_and(|text| text.contains(words))));
    said && rendered["answers"].as_u64().is_some_and(|agent| agent > before)
}

/// The self-check's last word once `within` passes on the world's clock, whatever the page is
/// doing meanwhile: that it ran out of time, and the page it last `seen`.
pub async fn overran(world: &tend_world::World, within: std::time::Duration, seen: std::sync::Arc<std::sync::Mutex<Option<serde_json::Value>>>) -> String {
    world.timers.sleep_until(world.clock.now() + within).await;
    let seen = seen.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let seen = seen.map_or_else(|| "nothing read from the page".to_owned(), |page| page.to_string());
    format!("SELF-CHECK overran its {}s deadline; it last saw {seen}", within.as_secs())
}

/// R1's root: one window of the saved layout (the first, in the window the app launched with), its
/// boards filled from the daemon of this build, under every root context the catalog's entries read.
#[cfg(feature = "desktop")]
mod root {
    use std::rc::Rc;
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use dioxus::prelude::*;
    use tend_supervise::Supervisor;
    use tend_view::{Data, Subject, Templates};
    use tend_wire::board::Snapshot;
    use tend_wire::stream::BuildId;
    use tend_world::{Install, World};

    use super::daemon::{DaemonLine, connect};
    use super::live::Link;
    use super::open_windows::use_windows;
    use super::panics::Caught;
    use super::roots::{Live, provide, read_data};
    use super::shell::{Arrivals, come_forward, use_lights};
    use super::{answered, overran};
    use crate::catalog::settings::updates::{UpdatePresses, UpdatesView};
    use crate::options::Options;
    use crate::updater::{AppHold, UpdateOutcome, UpdateUi, Updating, relaunch, run_updates};
    use crate::windows::{Layout, Opening};

    /// The daemon build this app ships: a daemon naming another is replaced, and a stream naming
    /// another is a skew. shortcut: spelled as R2 spells its own, from the crate version both roots
    /// share, until a release stamps one build into both.
    pub const BUILD: &str = concat!("tend-daemon-", env!("CARGO_PKG_VERSION"));

    /// What `main` resolves for the shell: the install, N1's supervisor for this build's daemon, the
    /// later launches knocking, which the root takes once, and the layout saved last.
    #[derive(Clone)]
    pub struct Shell {
        pub install: Install,
        /// The home folder, where the person's install file is.
        pub home: std::path::PathBuf,
        /// What Settings › This Mac shows of this install: the install file, or this build's
        /// arguments.
        pub placed: crate::catalog::settings::install::InstallView,
        pub supervisor: Arc<Supervisor>,
        pub build: BuildId,
        pub arrivals: Arc<Mutex<Option<Arrivals>>>,
        pub layout: Layout,
        /// What Settings › Updates says before the update loop does, and the loop's inputs when this
        /// build updates itself, which the root takes once.
        pub update_line: String,
        pub updating: Arc<Mutex<Option<Updating>>>,
    }

    const RECONNECT_AFTER: Duration = Duration::from_secs(1);
    const SELF_CHECK_EVERY: Duration = Duration::from_millis(200);

    const RENDERED: &str = r#"
    return {
      boards: document.querySelectorAll('[data-board]').length,
      regions: document.querySelectorAll('[data-region]').length,
      faces: document.querySelectorAll('[data-view="face"]').length,
      ink: getComputedStyle(document.documentElement).getPropertyValue('--color-ink').trim(),
      unreached: document.querySelector('[data-daemon-line]')?.textContent ?? null,
      answers: document.querySelectorAll('[data-turn="agent"]').length,
      said: [...document.querySelectorAll('[data-turn]')].map((turn) => turn.textContent),
    };
    "#;

    /// Types `words` into the composer as the person would; false while no composer is drawn.
    const TYPE: &str = r#"
    const box = document.querySelector('[data-composer] textarea');
    if (!box) return false;
    box.value = WORDS;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
    "#;

    const SEND: &str = r#"document.querySelector('[data-composer] [data-send]').click(); return true;"#;

    /// The system's notification, and this window's focus.
    /// shortcut: `osascript` names Script Editor as its sender, until a signed bundle takes a notifier.
    struct SystemNotes;

    impl crate::catalog::ask_notices::AskNotifier for SystemNotes {
        fn focused(&self) -> bool {
            dioxus::desktop::window().is_focused()
        }

        fn notify(&self, title: &str, body: &str) {
            let quoted = |words: &str| format!("\"{}\"", words.replace('\\', "\\\\").replace('"', "\\\""));
            let script = format!("display notification {} with title {}", quoted(body), quoted(title));
            std::thread::spawn(move || {
                if let Err(error) = std::process::Command::new("osascript").args(["-e", &script]).status() {
                    tracing::warn!(%error, "an ask's notification did not go");
                }
            });
        }
    }

    #[component]
    pub fn App() -> Element {
        let full_screen = use_lights();
        let world = use_context::<World>();
        let shell = use_context::<Shell>();
        let options = use_context::<Options>();
        let link = use_hook(Link::default);
        let unreached = use_signal(|| None::<String>);
        let problems = use_signal(Vec::<String>::new);
        let board = use_signal(|| None::<Snapshot>);
        let templates = use_signal(|| None::<Templates>);
        let data = use_context_provider(|| Signal::new(Data::default()));
        use_context_provider(|| Rc::new(SystemNotes) as Rc<dyn crate::catalog::ask_notices::AskNotifier>);
        use_context_provider({
            let door = link.clone();
            move || Rc::new(door) as Rc<dyn crate::pairing::PhoneDoor>
        });
        provide(&link, &world, shell.install.data_dir.join("drafts"));
        use_context_provider(|| shell.placed.clone());
        use_context_provider({
            let choices = crate::catalog::settings::install::FileChoices { files: world.files.clone(), home: shell.home.clone() };
            move || Rc::new(choices) as Rc<dyn crate::catalog::settings::install::InstallChoices>
        });
        let drawn = use_windows(&world, &shell, &options);
        let drawn_id = drawn.id;
        let mut layout = use_context_provider(|| drawn.layout);
        use_hook(|| {
            let opened = options.session.as_deref().and_then(|id| tend_view::SessionId::parse(id).ok());
            if let (Some(window), Some(session)) = (drawn_id, opened) {
                layout.write().open(window, Subject::Agent(session), Opening::Here);
            }
        });

        let arrivals = shell.arrivals.clone();
        use_future(move || {
            let arrivals = arrivals.lock().ok().and_then(|mut held| held.take());
            async move {
                if let Some(arrivals) = arrivals {
                    come_forward(arrivals).await;
                }
            }
        });
        let (updating, update_install, first) = (shell.updating.clone(), shell.install.clone(), shell.update_line.clone());
        let (held, holding) = (world.clone(), link.clone());
        use_future(move || hold_daemon(shell.clone(), held.clone(), holding.clone(), unreached, board));
        let (read, reading) = (world.clone(), link.clone());
        use_future(move || read_data(read.clone(), reading.clone(), board, templates, data, problems));
        let (shown, showing) = (world.clone(), link.clone());
        use_future(move || super::standing::follow_appearance(showing.clone(), shown.clone()));
        let row = use_context_provider(|| Signal::new(UpdatesView { line: first, ready: false, current: None }));
        let pressed = use_hook(|| {
            let (presses, pressed) = futures::channel::mpsc::unbounded();
            provide_context(Rc::new(Presses(presses)) as Rc<dyn UpdatePresses>);
            Rc::new(std::cell::RefCell::new(Some(pressed)))
        });
        let updated = world.clone();
        use_future(move || {
            let taken = updating.lock().ok().and_then(|mut held| held.take());
            keep_updated(updated.clone(), update_install.clone(), taken, pressed.borrow_mut().take(), row)
        });
        let say = options.say.clone();
        let checking = world.clone();
        use_future(move || self_check(checking.clone(), options.self_check, say.clone(), data));

        rsx! {
            if let Some(why) = unreached() {
                DaemonLine { why }
            }
            for why in problems() {
                p { role: "alert", "data-problem": "", "{why}" }
            }
            Caught {
                match (templates(), drawn_id) {
                    (Some(templates), Some(id)) => rsx! {
                        Live {
                            templates,
                            id,
                            full_screen: full_screen(),
                            on_title_press: |()| super::shell::press_title_bar(),
                        }
                    },
                    _ => rsx! { p { role: "status", "data-reading": "", "Reading the boards…" } },
                }
            }
        }
    }

    /// Holds the daemon for the app's life: N1 brings one of this build up and A6's `connect` checks
    /// its stream, which the board follows until it ends; then the root connects again, one connect
    /// at a time. While it has none, the shell says why.
    async fn hold_daemon(shell: Shell, world: World, link: Link, mut unreached: Signal<Option<String>>, mut board: Signal<Option<Snapshot>>) {
        loop {
            match connect(&shell.supervisor, &shell.install, world.files.as_ref(), shell.build.clone()).await {
                Ok((client, mut stream)) => {
                    unreached.set(None);
                    link.hold(Some(client));
                    board.set(stream.latest().cloned());
                    let ended = loop {
                        match stream.next().await {
                            Ok(Some(latest)) => board.set(Some(latest.clone())),
                            Ok(None) => break "Tend's local service closed its board.".to_owned(),
                            Err(error) => break error.to_string(),
                        }
                    };
                    link.hold(None);
                    unreached.set(Some(ended));
                }
                Err(why) => unreached.set(Some(why.to_string())),
            }
            world.timers.sleep_until(world.clock.now() + RECONNECT_AFTER).await;
        }
    }

    /// The person's Install and restart, on its way to the update loop.
    struct Presses(futures::channel::mpsc::UnboundedSender<()>);

    impl UpdatePresses for Presses {
        fn install(&self) {
            if self.0.unbounded_send(()).is_err() {
                tracing::warn!("Install and restart was pressed with no update loop running");
            }
        }
    }

    /// A16's loop for this build, its lines in Settings › Updates; once a build is swapped in, the
    /// app relaunches into it and ends. A build with nothing to update keeps the words it was given.
    async fn keep_updated(
        world: World,
        install: Install,
        updating: Option<Updating>,
        presses: Option<futures::channel::mpsc::UnboundedReceiver<()>>,
        mut row: Signal<UpdatesView>,
    ) {
        let (Some(Updating { channel, app, args }), Some(presses)) = (updating, presses) else { return };
        let hold = AppHold { install: install.clone(), files: world.files.clone() };
        let core = tend_update::UpdateCore::new(world.clone(), install, channel.feed, app.clone(), Arc::new(channel.key));
        let ui = UpdateUi {
            hold: Box::new(hold),
            show: Box::new(move |view| row.set(view)),
            presses,
            zone: jiff::tz::TimeZone::system(),
            clock: world.clock.clone(),
            timers: world.timers.clone(),
        };
        let UpdateOutcome::Relaunch(version) = run_updates(&core, ui).await;
        match world.processes.group(relaunch(&app, std::process::id(), &args)).await {
            // The relaunch must outlive this process: exiting here never drops its group.
            Ok(_relaunching) => std::process::exit(0),
            Err(fault) => row.set(UpdatesView { line: format!("{version} is installed; open Tend again to use it ({fault:?})."), ready: false, current: None }),
        }
    }
    /// Waits for a board with an agent on it, counts what the page rendered, prints it and exits: 0
    /// only when it drew a board and, with `say`, the person's typed words among the turns after Send
    /// in the board `--session` opened and an agent turn answering them; 1 once `within` passes,
    /// whatever the page is doing, naming what it last read.
    async fn self_check(world: World, within: Option<Duration>, say: Option<String>, data: Signal<Data>) {
        let Some(within) = within else { return };
        let seen = Arc::new(Mutex::new(None));
        let (watched, deadline) = (seen.clone(), world.clone());
        // On the runtime, not this window's loop: a page read that never answers cannot hold it.
        tokio::spawn(async move {
            println!("{}", overran(&deadline, within, watched).await);
            std::process::exit(1);
        });
        let read = || async {
            let rendered = crate::question::ask::<serde_json::Value>(RENDERED).await;
            if let Ok(page) = &rendered {
                *seen.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(page.clone());
            }
            rendered
        };
        let mut before = 0;
        while data.peek().agents.is_empty() {
            tokio::time::sleep(SELF_CHECK_EVERY).await;
        }
        if let Some(words) = &say {
            let typing = TYPE.replace("WORDS", &serde_json::Value::from(words.as_str()).to_string());
            while crate::question::ask::<bool>(&typing).await.ok() != Some(true) {
                tokio::time::sleep(SELF_CHECK_EVERY).await;
            }
            tokio::time::sleep(SELF_CHECK_EVERY).await;
            before = read().await.ok().and_then(|r| r["answers"].as_u64()).unwrap_or(0);
            let _ = crate::question::ask::<bool>(SEND).await;
            while !read().await.is_ok_and(|rendered| answered(&rendered, words, before)) {
                tokio::time::sleep(SELF_CHECK_EVERY).await;
            }
        }
        tokio::time::sleep(SELF_CHECK_EVERY).await;
        let rendered = read().await;
        let count = |key: &str| rendered.as_ref().ok().and_then(|r| r[key].as_u64()).unwrap_or(0);
        let shown = say.as_deref().is_none_or(|words| rendered.as_ref().is_ok_and(|r| answered(r, words, before)));
        let styled = rendered.as_ref().ok().and_then(|r| r["ink"].as_str()).is_some_and(|ink| !ink.is_empty());
        let passed = count("boards") > 0 && !data.peek().agents.is_empty() && shown && styled;
        match &rendered {
            Ok(rendered) => println!("SELF-CHECK {rendered}"),
            Err(error) => println!("SELF-CHECK could not read the page: {error}"),
        }
        std::process::exit(if passed { 0 } else { 1 });
    }
}
