//! The desktop app: its shell around the board and its hold on the daemon (A6), and the POC root.

pub mod daemon;
pub mod shell;

#[cfg(feature = "desktop")]
pub use poc::{App, BUILD, Shell};

/// The POC root, which the integrator moves onto `Route`.
#[cfg(feature = "desktop")]
mod poc {
    use std::rc::Rc;
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use dioxus::prelude::*;
    use tend_client::Client;
    use tend_supervise::Supervisor;
    use tend_view::{BoardPath, Data, SessionId};
    use tend_wire::board::Snapshot;
    use tend_wire::r#gen::types::{SessionsTranscriptInput, SessionsTranscriptInputRead};
    use tend_wire::stream::BuildId;
    use tend_wire::transcript::Transcript;
    use tend_world::{Install, World};

    use super::daemon::{DaemonLine, connect};
    use super::shell::{Arrivals, come_forward};
    use crate::catalog::conversation::composer::{Call, Composer, ComposerPorts, Turns, draft_store};
    use crate::model::{Problems, ViewModel, view_model};
    use crate::options::Options;
    use crate::view::Screen;

    /// The daemon build this app ships: a daemon naming another is replaced, and a stream naming
    /// another is a skew. shortcut: spelled as R2 spells its own, from the crate version both roots
    /// share, until a release stamps one build into both.
    pub const BUILD: &str = concat!("tend-daemon-", env!("CARGO_PKG_VERSION"));

    /// What `main` resolves for the shell: the install, N1's supervisor for this build's daemon, and
    /// the later launches knocking, which the root takes once.
    #[derive(Clone)]
    pub struct Shell {
        pub install: Install,
        pub supervisor: Arc<Supervisor>,
        pub build: BuildId,
        pub arrivals: Arc<Mutex<Option<Arrivals>>>,
    }

    const RECONNECT_AFTER: Duration = Duration::from_secs(1);
    const TRANSCRIPT_EVERY: Duration = Duration::from_secs(1);
    const SELF_CHECK_EVERY: Duration = Duration::from_millis(200);

    const RENDERED: &str = r#"
    return {
      sessions: document.querySelectorAll('[data-session]').length,
      picked: document.querySelector('[data-picked]')?.dataset.picked ?? null,
      shapes: document.querySelectorAll('[data-shape]').length,
      placeholders: document.querySelectorAll('[data-placeholder]').length,
      unreached: document.querySelector('[data-daemon-line]')?.textContent ?? null,
      turns: document.querySelectorAll('[data-turn]').length,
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

    const SEND: &str = r#"document.querySelector('[data-composer] button').click(); return true;"#;

    const NO_DAEMON: &str = "Tend is not connected to its local service yet.";

    /// The composer's calls go to the client the root holds now; while it holds none they are refused.
    struct Held(Signal<Option<Rc<Client>>>);

    impl Held {
        fn client(&self) -> Result<Rc<Client>, String> {
            self.0.peek().clone().ok_or_else(|| NO_DAEMON.to_owned())
        }
    }

    impl Turns for Held {
        fn prompt<'a>(&'a self, session: &'a SessionId, words: &'a str) -> Call<'a, ()> {
            Box::pin(async move { Turns::prompt(&*self.client()?, session, words).await })
        }

        fn steer<'a>(&'a self, session: &'a SessionId, words: &'a str) -> Call<'a, ()> {
            Box::pin(async move { Turns::steer(&*self.client()?, session, words).await })
        }

        fn stop<'a>(&'a self, session: &'a SessionId) -> Call<'a, Vec<String>> {
            Box::pin(async move { Turns::stop(&*self.client()?, session).await })
        }
    }

    #[component]
    pub fn App() -> Element {
        let world = use_context::<World>();
        let shell = use_context::<Shell>();
        let client = use_signal(|| None::<Rc<Client>>);
        let unreached = use_signal(|| None::<String>);
        let wall = world.clock.clone();
        use_context_provider(move || wall);
        let ports = world.clone();
        let drafts = shell.install.data_dir.join("drafts");
        use_context_provider(move || ComposerPorts {
            turns: Rc::new(Held(client)),
            drafts: draft_store(ports.files.clone(), drafts),
            clock: ports.clock.clone(),
            timers: ports.timers.clone(),
        });
        // shortcut: no board data yet, until A2's fill reads C2's board; the composer reads its agent's
        // state from it, so Stop shows only once that lands.
        use_context_provider(|| {
            Signal::new(Data {
                gardens: Vec::new(),
                scarves: Vec::new(),
                agents: Vec::new(),
                home_tendy: None,
                code_tendies: Vec::new(),
                asks: Vec::new(),
                drawn: Vec::new(),
                pages: Vec::new(),
                threads: Vec::new(),
            })
        });
        use_context_provider(|| Signal::new(BoardPath::home()));

        let options = use_context::<Options>();
        let snapshot = use_signal(|| None::<Snapshot>);
        let mut picked = use_signal(|| options.session.clone());
        let transcript = use_signal(|| None::<(String, Transcript)>);
        let problems = use_signal(Problems::default);
        let model = use_memo(move || {
            let transcript = transcript.read();
            view_model(snapshot.read().as_ref(), picked.read().as_deref(), transcript.as_ref().map(|(id, t)| (id.as_str(), t)), &problems.read())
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
        let held = world.clone();
        use_future(move || hold_daemon(shell.clone(), held.clone(), client, unreached, snapshot, problems));
        use_future(move || poll_transcript(client, model, transcript, problems));
        let say = options.say.clone();
        use_future(move || self_check(options.self_check, say.clone(), model));

        // shortcut: the POC Screen, not A4's Route, until the conversation entry draws turns and the
        // composer and `Signal<Data>` follows the daemon; then the root mounts Route as the web build does.
        let session = model().picked.and_then(|id| SessionId::parse(id).ok());
        rsx! {
            if let Some(why) = unreached() {
                DaemonLine { why }
            }
            Screen { model: model(), on_pick: move |id| picked.set(Some(id)),
                if let Some(session) = session {
                    Composer { key: "{session}", session }
                }
            }
        }
    }

    /// Holds the daemon for the app's life: N1 brings one of this build up and A6's `connect` checks
    /// its stream, which the board follows until it ends; then the root connects again, one connect
    /// at a time. While it has none, the shell says why.
    async fn hold_daemon(
        shell: Shell,
        world: World,
        mut client: Signal<Option<Rc<Client>>>,
        mut unreached: Signal<Option<String>>,
        mut snapshot: Signal<Option<Snapshot>>,
        mut problems: Signal<Problems>,
    ) {
        loop {
            match connect(&shell.supervisor, &shell.install, world.files.as_ref(), shell.build.clone()).await {
                Ok((held, mut stream)) => {
                    unreached.set(None);
                    problems.write().board = None;
                    client.set(Some(Rc::new(held)));
                    snapshot.set(stream.latest().cloned());
                    let ended = loop {
                        match stream.next().await {
                            Ok(Some(latest)) => snapshot.set(Some(latest.clone())),
                            Ok(None) => break "the daemon closed the board stream".to_owned(),
                            Err(error) => break error.to_string(),
                        }
                    };
                    problems.write().board = Some(ended);
                    client.set(None);
                }
                Err(why) => unreached.set(Some(why.to_string())),
            }
            world.timers.sleep_until(world.clock.now() + RECONNECT_AFTER).await;
        }
    }

    async fn poll_transcript(
        client: Signal<Option<Rc<Client>>>,
        model: Memo<ViewModel>,
        mut transcript: Signal<Option<(String, Transcript)>>,
        mut problems: Signal<Problems>,
    ) {
        loop {
            let held = client.peek().clone();
            if let (Some(id), Some(client)) = (model.peek().picked.clone(), held) {
                let recent =
                    SessionsTranscriptInput { id: id.clone(), read: Some(SessionsTranscriptInputRead::Recent), cursor: None, content_id: None, offset: None };
                match client.transcript(&recent).await {
                    Ok(answer) => {
                        transcript.set(Some((id, answer)));
                        problems.write().transcript = None;
                    }
                    Err(error) => problems.write().transcript = Some(error.to_string()),
                }
            }
            tokio::time::sleep(TRANSCRIPT_EVERY).await;
        }
    }

    /// Waits up to `within` for the page, counts what it rendered, prints it and exits: 0 only when it
    /// found sessions and turns, and, with `say`, the person's typed words among the turns after Send.
    /// Without `say` it also needs shapes, as a board the TS daemon seeds has.
    async fn self_check(within: Option<Duration>, say: Option<String>, model: Memo<ViewModel>) {
        let Some(within) = within else { return };
        let ready = async {
            match &say {
                Some(words) => {
                    let typing = TYPE.replace("WORDS", &serde_json::Value::from(words.as_str()).to_string());
                    while document::eval(&typing).join::<bool>().await.ok() != Some(true) {
                        tokio::time::sleep(SELF_CHECK_EVERY).await;
                    }
                    tokio::time::sleep(SELF_CHECK_EVERY).await;
                    let _ = document::eval(SEND).join::<bool>().await;
                    while !model.peek().turns.iter().any(|turn| turn.text.contains(words.as_str())) {
                        tokio::time::sleep(SELF_CHECK_EVERY).await;
                    }
                }
                None => {
                    while model.peek().board.is_none() || model.peek().turns.len() < 2 {
                        tokio::time::sleep(SELF_CHECK_EVERY).await;
                    }
                }
            }
        };
        let _ = tokio::time::timeout(within, ready).await;
        tokio::time::sleep(SELF_CHECK_EVERY).await;
        let rendered = document::eval(RENDERED).join::<serde_json::Value>().await;
        let count = |key: &str| rendered.as_ref().ok().and_then(|r| r[key].as_u64()).unwrap_or(0);
        let said = |words: &str| {
            rendered
                .as_ref()
                .ok()
                .and_then(|r| r["said"].as_array().cloned())
                .unwrap_or_default()
                .iter()
                .any(|turn| turn.as_str().is_some_and(|text| text.contains(words)))
        };
        let shown = match &say {
            Some(words) => said(words),
            None => count("shapes") > 0,
        };
        let passed = count("sessions") > 0 && count("turns") > 0 && shown;
        match &rendered {
            Ok(rendered) => println!("SELF-CHECK {rendered}"),
            Err(error) => println!("SELF-CHECK could not read the page: {error}"),
        }
        std::process::exit(if passed { 0 } else { 1 });
    }
}
