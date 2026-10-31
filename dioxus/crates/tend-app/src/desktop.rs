//! The desktop app: its shell around the board and its hold on the daemon (A6), and the POC root.

pub mod daemon;
pub mod shell;

#[cfg(feature = "desktop")]
pub use poc::{App, drafts_folder};

/// The POC root, which the integrator moves onto `Route`.
#[cfg(feature = "desktop")]
mod poc {
    use std::rc::Rc;
    use std::time::Duration;

    use dioxus::prelude::*;
    use tend_client::Client;
    use tend_view::{BoardPath, Data, SessionId};
    use tend_wire::board::Snapshot;
    use tend_wire::r#gen::types::{SessionsTranscriptInput, SessionsTranscriptInputRead};
    use tend_wire::transcript::Transcript;
    use tend_world::World;

    use crate::catalog::conversation::composer::{Composer, ComposerPorts, draft_store};
    use crate::model::{Problems, ViewModel, view_model};
    use crate::options::Options;
    use crate::view::Screen;

    const TRANSCRIPT_EVERY: Duration = Duration::from_secs(1);
    const SELF_CHECK_EVERY: Duration = Duration::from_millis(200);

    const RENDERED: &str = r#"
    return {
      sessions: document.querySelectorAll('[data-session]').length,
      picked: document.querySelector('[data-picked]')?.dataset.picked ?? null,
      shapes: document.querySelectorAll('[data-shape]').length,
      placeholders: document.querySelectorAll('[data-placeholder]').length,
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

    /// Where the composer keeps each session's unsent words.
    /// shortcut: beside the daemon's socket, until A6's connect hands the app its own `Install`.
    pub fn drafts_folder(options: &Options) -> std::path::PathBuf {
        options.socket.with_file_name("drafts")
    }

    /// The person's client: with the credential the Rust daemon keeps in `credentials/app` beside its
    /// socket (R2's `app_credential`), or none for the TS daemon, which writes none.
    /// shortcut: read from that file, until A6's connect hands the app its credential.
    fn person(socket: &std::path::Path) -> Client {
        match std::fs::read_to_string(socket.with_file_name("credentials").join("app")) {
            Ok(credential) => Client::for_app(socket, credential.trim()).unwrap_or_else(|_| Client::new(socket)),
            Err(_) => Client::new(socket),
        }
    }

    #[component]
    pub fn App() -> Element {
        let options = use_context::<Options>();
        let world = use_context::<World>();
        let socket = options.socket.clone();
        let wall = world.clock.clone();
        use_context_provider(move || wall);
        use_context_provider(move || ComposerPorts {
            turns: Rc::new(person(&socket)),
            drafts: draft_store(world.files.clone(), drafts_folder(&options)),
            clock: world.clock.clone(),
            timers: world.timers.clone(),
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

        let socket = options.socket.clone();
        use_future(move || follow_board(person(&socket), snapshot, problems));
        let socket = options.socket.clone();
        use_future(move || poll_transcript(person(&socket), model, transcript, problems));
        let say = options.say.clone();
        use_future(move || self_check(options.self_check, say.clone(), model));

        // shortcut: the POC Screen, not A4's Route, until the conversation entry draws turns and the
        // composer and `Signal<Data>` follows the daemon; then the root mounts Route as the web build does.
        let session = model().picked.and_then(|id| SessionId::parse(id).ok());
        rsx! {
            Screen { model: model(), on_pick: move |id| picked.set(Some(id)),
                if let Some(session) = session {
                    Composer { key: "{session}", session }
                }
            }
        }
    }

    async fn follow_board(client: Client, mut snapshot: Signal<Option<Snapshot>>, mut problems: Signal<Problems>) {
        let mut stream = match client.board().await {
            Ok(stream) => stream,
            Err(error) => return problems.write().board = Some(error.to_string()),
        };
        loop {
            match stream.next().await {
                Ok(Some(latest)) => snapshot.set(Some(latest.clone())),
                Ok(None) => return problems.write().board = Some("the daemon closed the board stream".into()),
                Err(error) => return problems.write().board = Some(error.to_string()),
            }
        }
    }

    async fn poll_transcript(client: Client, model: Memo<ViewModel>, mut transcript: Signal<Option<(String, Transcript)>>, mut problems: Signal<Problems>) {
        loop {
            if let Some(id) = model.peek().picked.clone() {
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
