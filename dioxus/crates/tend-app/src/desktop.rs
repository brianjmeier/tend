use std::time::Duration;

use dioxus::prelude::*;
use tend_client::Client;
use tend_wire::board::Snapshot;
use tend_wire::r#gen::types::{SessionsTranscriptInput, SessionsTranscriptInputRead};
use tend_wire::transcript::Transcript;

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
};
"#;

#[component]
pub fn App() -> Element {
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
    use_future(move || follow_board(Client::new(socket.clone()), snapshot, problems));
    let socket = options.socket.clone();
    use_future(move || poll_transcript(Client::new(socket.clone()), model, transcript, problems));
    use_future(move || self_check(options.self_check, model));

    rsx! {
        Screen { model: model(), on_pick: move |id| picked.set(Some(id)) }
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

async fn self_check(within: Option<Duration>, model: Memo<ViewModel>) {
    let Some(within) = within else { return };
    let ready = async {
        while !model.peek().board.is_some() || model.peek().turns.len() < 2 {
            tokio::time::sleep(SELF_CHECK_EVERY).await;
        }
    };
    let _ = tokio::time::timeout(within, ready).await;
    tokio::time::sleep(SELF_CHECK_EVERY).await;
    let rendered = document::eval(RENDERED).join::<serde_json::Value>().await;
    let count = |key: &str| rendered.as_ref().ok().and_then(|r| r[key].as_u64()).unwrap_or(0);
    let passed = count("sessions") > 0 && count("shapes") > 0 && count("turns") > 0;
    match &rendered {
        Ok(rendered) => println!("SELF-CHECK {rendered}"),
        Err(error) => println!("SELF-CHECK could not read the page: {error}"),
    }
    std::process::exit(if passed { 0 } else { 1 });
}
