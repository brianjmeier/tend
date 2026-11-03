//! The desktop app: its shell around the board and its hold on the daemon (A6), its live adapters,
//! and R1's root.

pub mod daemon;
pub mod live;
#[cfg(feature = "desktop")]
mod open_windows;
pub mod panics;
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
    use super::live::{self, Desk, Link};
    use super::open_windows::use_windows;
    use super::panics::Caught;
    use super::shell::{Arrivals, come_forward, use_lights};
    use super::{answered, overran};
    use crate::catalog::ask::Answers;
    use crate::catalog::comments::outbox::Outbox;
    use crate::catalog::conversation::composer::{ComposerPorts, Starts, draft_store};
    use crate::catalog::conversation::{READ_EVERY, Transcripts};
    use crate::catalog::desk::DeskFiles;
    use crate::catalog::header::SessionVerbs;
    use crate::catalog::logs::Logs;
    use crate::catalog::refusals::Refusals;
    use crate::catalog::setting::SettingWrites;
    use crate::catalog::settings::SettingsReads;
    use crate::catalog::settings::accounts::AccountWrites;
    use crate::catalog::terminal::TakenOver;
    use crate::options::Options;
    use crate::windows::{Layout, Opening, Window};

    /// The daemon build this app ships: a daemon naming another is replaced, and a stream naming
    /// another is a skew. shortcut: spelled as R2 spells its own, from the crate version both roots
    /// share, until a release stamps one build into both.
    pub const BUILD: &str = concat!("tend-daemon-", env!("CARGO_PKG_VERSION"));

    /// What `main` resolves for the shell: the install, N1's supervisor for this build's daemon, the
    /// later launches knocking, which the root takes once, and the layout saved last.
    #[derive(Clone)]
    pub struct Shell {
        pub install: Install,
        pub supervisor: Arc<Supervisor>,
        pub build: BuildId,
        pub arrivals: Arc<Mutex<Option<Arrivals>>>,
        pub layout: Layout,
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
        use_lights();
        let world = use_context::<World>();
        let shell = use_context::<Shell>();
        let options = use_context::<Options>();
        let link = use_hook(Link::default);
        let unreached = use_signal(|| None::<String>);
        let problems = use_signal(Vec::<String>::new);
        let board = use_signal(|| None::<Snapshot>);
        let templates = use_signal(|| None::<Templates>);
        let data = use_context_provider(|| Signal::new(Data::default()));
        let wall = world.clock.clone();
        use_context_provider(move || wall);
        let timers = world.timers.clone();
        use_context_provider(move || timers);
        use_context_provider(jiff::tz::TimeZone::system);
        let ports = (world.clone(), link.clone(), shell.install.data_dir.join("drafts"));
        use_context_provider({
            let link = link.clone();
            move || Rc::new(link) as Rc<dyn crate::catalog::conversation::attaching::Uploads>
        });
        use_context_provider(|| Rc::new(SystemNotes) as Rc<dyn crate::catalog::ask_notices::AskNotifier>);
        use_context_provider(move || ComposerPorts {
            turns: Rc::new(ports.1.clone()),
            drafts: draft_store(ports.0.files.clone(), ports.2.clone()),
            clock: ports.0.clock.clone(),
            timers: ports.0.timers.clone(),
        });
        provide(&link, &world);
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
        let (held, holding) = (world.clone(), link.clone());
        use_future(move || hold_daemon(shell.clone(), held.clone(), holding.clone(), unreached, board));
        let (read, reading) = (world.clone(), link.clone());
        use_future(move || read_data(read.clone(), reading.clone(), board, templates, data, problems));
        let (shown, showing) = (world.clone(), link.clone());
        use_future(move || super::standing::follow_appearance(showing.clone(), shown.clone()));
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
                    (Some(templates), Some(id)) => rsx! { Live { templates, id } },
                    _ => rsx! { p { role: "status", "data-reading": "", "Reading the boards…" } },
                }
            }
        }
    }

    /// The window, once the templates its boards open on are read.
    #[component]
    fn Live(templates: Templates, id: crate::windows::WindowId) -> Element {
        use_context_provider(|| templates);
        rsx! { Window { id } }
    }

    /// Every daemon port the catalog's entries read, each through `link`.
    fn provide(link: &Link, world: &World) {
        let shared = Rc::new(link.clone());
        use_context_provider(|| shared.clone() as Rc<dyn Transcripts>);
        use_context_provider(|| shared.clone() as Rc<dyn Answers>);
        use_context_provider(|| shared.clone() as Rc<dyn SessionVerbs>);
        use_context_provider(|| shared.clone() as Rc<dyn Starts>);
        use_context_provider(|| shared.clone() as Rc<dyn crate::catalog::press::Actions>);
        use_context_provider(|| shared.clone() as Rc<dyn crate::palette::TendyStarts>);
        use_context_provider(|| shared.clone() as Rc<dyn crate::catalog::new_garden::GardenVerbs>);
        use_context_provider(|| shared.clone() as Rc<dyn SettingsReads>);
        use_context_provider(|| shared.clone() as Rc<dyn AccountWrites>);
        use_context_provider(|| shared.clone() as Rc<dyn Outbox>);
        use_context_provider(|| shared.clone() as Rc<dyn crate::catalog::health::HealthReads>);
        use_context_provider(|| shared.clone() as Rc<dyn crate::catalog::home_foot::FootReads>);
        use_context_provider(|| shared.clone() as Rc<dyn crate::catalog::code_tendy::TendyBoard>);
        use_context_provider(|| shared.clone() as Rc<dyn Refusals>);
        use_context_provider(|| shared.clone() as Rc<dyn Logs>);
        use_context_provider(|| shared as Rc<dyn SettingWrites>);
        let desk = Desk { link: link.clone(), clock: world.clock.clone(), timers: world.timers.clone() };
        use_context_provider(|| Rc::new(desk) as Rc<dyn DeskFiles>);
        use_context_provider(|| Signal::new(TakenOver::default()));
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

    /// Reads the templates once, then the boards' data every [`READ_EVERY`] while the board stream
    /// is followed.
    async fn read_data(
        world: World,
        link: Link,
        board: Signal<Option<Snapshot>>,
        mut templates: Signal<Option<Templates>>,
        mut data: Signal<Data>,
        mut problems: Signal<Vec<String>>,
    ) {
        loop {
            let followed = board.peek().clone();
            if let Some(followed) = followed {
                if templates.peek().is_none() {
                    match live::templates(&link).await {
                        Ok(read) => templates.set(Some(read)),
                        Err(why) => problems.set(vec![why]),
                    }
                }
                let (read, said) = live::data(&link, &followed).await;
                if *data.peek() != read {
                    data.set(read);
                }
                if *problems.peek() != said {
                    problems.set(said);
                }
            }
            world.timers.sleep_until(world.clock.now() + READ_EVERY).await;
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
            let rendered = document::eval(RENDERED).join::<serde_json::Value>().await;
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
            while document::eval(&typing).join::<bool>().await.ok() != Some(true) {
                tokio::time::sleep(SELF_CHECK_EVERY).await;
            }
            tokio::time::sleep(SELF_CHECK_EVERY).await;
            before = read().await.ok().and_then(|r| r["answers"].as_u64()).unwrap_or(0);
            let _ = document::eval(SEND).join::<bool>().await;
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
