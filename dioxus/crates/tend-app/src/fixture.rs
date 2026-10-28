use dioxus::prelude::*;
use tend_wire::board::{BoardEvent, Snapshot};
use tend_wire::stream::{BOARD_MAX_BYTES, StreamReader};
use tend_wire::transcript::Transcript;

use crate::model::{Problems, view_model};
use crate::view::Screen;

const BOARD_STREAM: &[u8] = include_bytes!("../../tend-wire/fixtures/board-stream.ndjson");
const TRANSCRIPT: &str = include_str!("../../tend-wire/fixtures/transcript-answer.json");

fn first_snapshot() -> Option<Snapshot> {
    let mut reader = StreamReader::<BoardEvent>::new(BOARD_MAX_BYTES);
    BOARD_STREAM.split(|byte| *byte == b'\n').find_map(|line| match reader.line(line) {
        Ok(Some(BoardEvent::Snapshot { snapshot })) => Some(snapshot),
        _ => None,
    })
}

#[component]
pub fn App() -> Element {
    let snapshot = use_hook(first_snapshot);
    let transcript: Option<Transcript> = use_hook(|| serde_json::from_str(TRANSCRIPT).ok());
    let mut picked = use_signal(|| None::<String>);
    let id = picked().or_else(|| snapshot.as_ref().and_then(|s| s.stations.first()?.sessions.first().map(|s| s.id.clone())));
    let model = view_model(snapshot.as_ref(), picked().as_deref(), id.as_deref().zip(transcript.as_ref()), &Problems::default());
    rsx! {
        Screen { model, on_pick: move |id| picked.set(Some(id)) }
    }
}
