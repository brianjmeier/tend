//! R1's live adapters against a daemon served for real on a temp socket: each region's port calls
//! the procedure the daemon serves for it, with the input it takes, and hands the region the answer.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use futures::StreamExt;
use serde_json::{Value, json};
use tend_app::catalog::ask::{Answer, Answers};
use tend_app::catalog::comments::outbox::{self, Draft, Outbox};
use tend_app::catalog::conversation::Transcripts;
use tend_app::catalog::conversation::composer::{OfferedModel, Starting, Starts, Turns};
use tend_app::catalog::desk::{DeskFiles, Entry};
use tend_app::catalog::header::{SessionVerbs, Verb};
use tend_app::catalog::setting::SettingWrites;
use tend_app::catalog::settings::{SectionView, SettingsReads};
use tend_app::desktop::live::{Desk, Link, data};
use tend_client::Client;
use tend_serve::{BuildId, Server, Snapshot, Speakers};
use tend_view::{Asker, At, Data, PageBody, PageId, RegionId, ScarfId, SessionId, Subject, TendyDrawn, Thread, ThreadId, View, WorkState};
use tend_wire::r#gen::memory;
use tend_wire::r#gen::sessions;
use tend_wire::r#gen::stations;
use tend_wire::r#gen::types::{
    ConversationPromptAnswer, ConversationPromptTurn, ConversationRecallAnswer, ConversationWithdrawn, Empty, NoInput, SessionFileReading, SessionFileStamp,
    SessionFolderEntry, SessionFolderEntryKind, SessionFolderListing, SessionsAbortInput, SessionsFilesListInput, SessionsFilesReadInput, SessionsPromptInput,
    SessionsRestInput, SessionsReviveInput, SessionsTranscriptAnswer, SessionsTranscriptInput, SpawnAnswer, StationsConfigureInput,
};
use tend_wire::next::{
    Answered, AnsweredBy, Answering, AsksAnswer, AsksList, AsksUndo, BoardOf, BoardsDrawn, BoardsPages, CommentsReply, CommentsResolve, CommentsSend,
    CommentsThreads, Control, Done, ERRANDS, GardensList, GardensSuggestions, HomeTendyOf, LinkState, ListedSetting, MachineLink, MachinesLinks, Prose,
    Refusal, RefusalKind, ReplyOn, ScarvesList, Sending, SessionOf, SessionsRevealed, SessionsSpawnOn, SessionsState, Setting, SettingsList, SettingsSection,
    SpawnOn, TendiesDrawn, TendiesList, ThreadOf, UndoOf,
};
use tend_world::FakeWorld;
use tokio::task::JoinHandle;

mod common;

const APP: &str = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";

struct NoSessions;

impl Speakers for NoSessions {
    fn speaker(&self, _: &str) -> Option<SessionId> {
        None
    }
}

/// What the fake daemon was asked, by procedure, in order.
#[derive(Clone, Default)]
struct Asked(Arc<Mutex<Vec<(&'static str, Value)>>>);

impl Asked {
    fn note(&self, name: &'static str, input: &impl serde::Serialize) {
        self.0.lock().unwrap().push((name, serde_json::to_value(input).unwrap()));
    }

    fn all(&self) -> Vec<(&'static str, Value)> {
        self.0.lock().unwrap().clone()
    }
}

struct Daemon {
    _dir: tempfile::TempDir,
    serving: JoinHandle<()>,
    link: Link,
}

impl Drop for Daemon {
    fn drop(&mut self) {
        self.serving.abort();
    }
}

/// A daemon serving whatever `serve` registers, and a link to it as the person's app.
async fn daemon(serve: impl FnOnce(&mut Server)) -> Daemon {
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("daemon.sock");
    let (_, watching) = tokio::sync::watch::channel(Snapshot { revision: 1, rows: json!([]) });
    let mut server = Server::new(BuildId::from_static("b-live"), APP.to_owned(), Arc::new(NoSessions));
    server.stream(watching);
    serve(&mut server);
    let at = socket.clone();
    let serving = tokio::spawn(async move { server.serve(&at).await.unwrap() });
    while tokio::net::UnixStream::connect(&socket).await.is_err() {
        tokio::task::yield_now().await;
    }
    Daemon { _dir: dir, serving, link: Link::to(Client::for_app(&socket, APP).unwrap()) }
}

fn session(id: &str) -> SessionId {
    SessionId::parse(id).unwrap()
}

fn refused(why: &str) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why: why.to_owned() }
}

/// The board stream as the daemon publishes it: one garden with a working and a resting session.
fn board() -> tend_wire::board::Snapshot {
    let conversation = |status: &str| json!({ "status": status, "revision": 0, "epoch": 0, "program": "claude-code", "statusLine": null, "question": null });
    let session = |id: &str, status: &str| json!({ "id": id, "callsign": id.trim_start_matches("s-"), "displayName": id, "subtitle": null, "alive": true, "machine": "local", "lastLine": (status == "running").then_some("Capping the retries."), "conversation": conversation(status) });
    serde_json::from_value(json!({
        "revision": 3,
        "stations": [{ "id": "home", "title": "home", "sessions": [session("s-bold-finch", "running"), session("s-calm-otter", "idle")], "boards": {}, "draw": null, "frame": null }]
    }))
    .unwrap()
}

#[tokio::test]
async fn an_agent_wears_the_scarf_its_session_hosts_and_its_programs_name_only_while_that_read_fails() {
    let live = daemon(|server| {
        server.handle::<tend_wire::next::SessionsHosting>(|of: SessionOf| {
            let answer = if of.session.as_str() == "s-bold-finch" {
                Ok(tend_wire::next::SessionHosting {
                    display_name: "bold-finch".to_owned(),
                    identity_revision: 0,
                    alive: true,
                    scarf: ScarfId::parse("builder").unwrap(),
                    pinned: None,
                    ladders: Vec::new(),
                    worktree: false,
                    gated: false,
                })
            } else {
                Err(refused("no record"))
            };
            futures::future::ready(answer)
        });
    })
    .await;

    let (filled, _) = data(&live.link, &board()).await;

    let worn: Vec<&str> = filled.agents.iter().map(|agent| agent.scarf.as_str()).collect();
    assert_eq!(worn, ["builder", "claude-code"]);
    assert!(!filled.agents[0].gated, "the roster did not say what the daemon said of its gate");
    let lines: Vec<Option<&str>> = filled.agents.iter().map(|agent| agent.last_line.as_deref()).collect();
    assert_eq!(lines, [Some("Capping the retries."), None], "an agent carries the last line its session's row says");
}

#[tokio::test]
async fn an_agent_on_a_machine_away_says_which_and_when_it_was_last_heard_and_one_on_a_machine_up_does_not() {
    let (seen, since) = (At::constant(1_767_603_000, 0), At::constant(1_767_603_600, 0));
    let live = daemon(move |server| {
        server.handle::<MachinesLinks>(move |_: NoInput| {
            futures::future::ready(Ok(vec![
                MachineLink { machine: "devbox".to_owned(), link: LinkState::Down { since }, seen: Some(seen) },
                MachineLink { machine: "lab".to_owned(), link: LinkState::Connected, seen: Some(seen) },
                MachineLink { machine: "gpu".to_owned(), link: LinkState::SignedOut, seen: None },
                MachineLink { machine: "slow".to_owned(), link: LinkState::Slow, seen: Some(seen) },
            ]))
        });
    })
    .await;
    let mut shown = board();
    shown.stations[0].sessions[0].machine = "devbox".to_owned();
    shown.stations[0].sessions[1].machine = "lab".to_owned();
    let mut gpu = shown.clone();
    gpu.stations[0].sessions[0].machine = "gpu".to_owned();
    gpu.stations[0].sessions[1].machine = "slow".to_owned();

    let (filled, _) = data(&live.link, &shown).await;
    let (signed_out, _) = data(&live.link, &gpu).await;

    let away: Vec<_> = filled.agents.iter().chain(&signed_out.agents).map(|agent| agent.away.clone()).collect();
    let down = tend_view::Away { machine: "devbox".to_owned(), seen: Some(seen), how: tend_view::AwayHow::Down { since } };
    let gone = tend_view::Away { machine: "gpu".to_owned(), seen: None, how: tend_view::AwayHow::SignedOut };
    assert_eq!(away, [Some(down), None, Some(gone), None]);
}

#[tokio::test]
async fn the_boards_are_filled_from_the_stream_s_agents_with_each_one_s_state_and_drawing_and_the_daemon_s_lists() {
    let fixture = Data::fixture();
    let (gardens, scarves, tendies, asks) = (fixture.gardens.clone(), fixture.scarves.clone(), fixture.code_tendies.clone(), fixture.asks.clone());
    let waiting = WorkState::WaitingOnYou { ask: fixture.asks[0].id.clone(), since: At::constant(1_767_603_000, 0) };
    let state = waiting.clone();
    let drawn = View::Prose(Prose { markdown: "plan".to_owned() });
    let card = drawn.clone();
    let (sweeper, swept) = (fixture.code_tendies[0].id.clone(), drawn.clone());
    let tendy = sweeper.clone();
    let live = daemon(move |server| {
        server.handle::<MachinesLinks>(|_: NoInput| futures::future::ready(Ok(Vec::new())));
        server.handle::<GardensList>(move |_: NoInput| futures::future::ready(Ok(gardens.clone())));
        server.handle::<GardensSuggestions>(|_: NoInput| futures::future::ready(Ok(Vec::new())));
        server.handle::<ScarvesList>(move |_: NoInput| futures::future::ready(Ok(scarves.clone())));
        server.handle::<TendiesList>(move |_: NoInput| futures::future::ready(Ok(tendies.clone())));
        server.handle::<AsksList>(move |_: NoInput| futures::future::ready(Ok(asks.clone())));
        server.handle::<HomeTendyOf>(move |_: NoInput| futures::future::ready(Ok(Some(session("s-calm-otter")))));
        server.handle::<TendiesDrawn>(move |_: NoInput| {
            futures::future::ready(Ok(BTreeMap::from([(sweeper.clone(), BTreeMap::from([(RegionId::parse("card").unwrap(), swept.clone())]))])))
        });
        server.handle::<SessionsState>(move |of: SessionOf| {
            let answer = if of.session.as_str() == "s-bold-finch" { Ok(state.clone()) } else { Err(refused("no roster row")) };
            futures::future::ready(answer)
        });
        server.handle::<BoardsDrawn>(move |of: BoardOf| {
            let mine = of.board == Subject::Agent(session("s-bold-finch"));
            futures::future::ready(Ok(if mine { BTreeMap::from([(RegionId::parse("card").unwrap(), card.clone())]) } else { BTreeMap::new() }))
        });
    })
    .await;

    let (filled, problems) = data(&live.link, &board()).await;

    assert_eq!(problems, Vec::<String>::new());
    assert_eq!(filled.home_tendy, Some(session("s-calm-otter")));
    assert_eq!(filled.tendy_drawn, [TendyDrawn { tendy, region: RegionId::parse("card").unwrap(), view: drawn.clone() }]);
    assert_eq!((filled.gardens, filled.scarves, filled.code_tendies, filled.asks), (fixture.gardens, fixture.scarves, fixture.code_tendies, fixture.asks));
    let agents: Vec<_> = filled.agents.iter().map(|agent| (agent.callsign.as_str(), agent.garden.as_ref().map(|g| g.as_str()), agent.state.clone())).collect();
    assert_eq!(
        agents,
        [
            ("bold-finch", Some("home"), waiting),
            ("calm-otter", Some("home"), WorkState::WaitingOnYou { ask: "ask-7".parse().unwrap(), since: "2026-01-05T08:02:00Z".parse().unwrap() })
        ],
        "a state the daemon cannot say is read off the stream, and an agent with an open ask of its own waits on the person"
    );
    assert_eq!(filled.drawn.iter().map(|d| (d.session.as_str(), d.region.as_str(), d.view.clone())).collect::<Vec<_>>(), [("s-bold-finch", "card", drawn)]);
}

#[tokio::test]
async fn a_list_the_daemon_refuses_leaves_its_part_empty_and_says_why() {
    let live = daemon(|server| {
        server.handle::<GardensList>(|_: NoInput| futures::future::ready(Err(refused("gardens are not open"))));
    })
    .await;

    let (filled, problems) = data(&live.link, &board()).await;

    assert!(filled.gardens.is_empty());
    assert!(problems.iter().any(|why| why.contains("gardens are not open")), "{problems:?}");
}

#[tokio::test]
async fn a_conversation_reads_its_recent_rows_and_its_composer_queues_steers_and_stops_with_the_words_taken_back() {
    let asked = Asked::default();
    let (prompts, stops) = (asked.clone(), asked.clone());
    let live = daemon(move |server| {
        server.handle::<sessions::Transcript>(|input: SessionsTranscriptInput| {
            let rows = json!({ "items": [{ "item": { "role": "user", "parts": [{ "kind": "text", "text": format!("hello {}", input.id) }] } }] });
            futures::future::ready(Ok(serde_json::from_value::<SessionsTranscriptAnswer>(rows).unwrap()))
        });
        server.handle::<sessions::Prompt>(move |input: SessionsPromptInput| {
            prompts.note("sessions.prompt", &input);
            futures::future::ready(Ok(ConversationPromptAnswer { turn: ConversationPromptTurn::Queued }))
        });
        server.handle::<sessions::Recall>(move |input: SessionsAbortInput| {
            stops.note("sessions.recall", &input);
            let withdrawn = vec![ConversationWithdrawn { message: "and then".to_owned(), recall: None, attachments: Vec::new() }];
            futures::future::ready(Ok(ConversationRecallAnswer { stopping: true, withdrawn }))
        });
    })
    .await;
    let finch = session("s-bold-finch");

    let rows = live.link.recent(&finch).await.unwrap();
    live.link.prompt(&finch, "next").await.unwrap();
    live.link.steer(&finch, "now").await.unwrap();
    let withdrawn = live.link.stop(&finch).await.unwrap();

    assert_eq!(rows.len(), 1);
    assert_eq!(serde_json::to_value(&rows[0].item).unwrap()["parts"][0]["text"], "hello s-bold-finch");
    let deliveries: Vec<(Value, Value)> =
        asked.all().iter().filter(|(name, _)| *name == "sessions.prompt").map(|(_, i)| (i["message"].clone(), i["delivery"].clone())).collect();
    assert_eq!(deliveries, [(json!("next"), json!("queue")), (json!("now"), json!("steer"))]);
    assert_eq!(withdrawn, ["and then"]);
}

fn here_is_mac() -> tend_wire::r#gen::types::MemoryMachinesAnswer {
    serde_json::from_value(serde_json::json!({
        "hosts": [{ "machine": "mac", "local": true, "memory": {
            "totalBytes": 1, "availableBytes": 1, "floorBytes": 0, "floor": "derived", "waiting": 0, "reservedBytes": 0,
        } }],
        "unreachable": [],
    }))
    .unwrap()
}

#[tokio::test]
async fn a_new_agent_is_spawned_wearing_its_scarf_with_its_first_message_and_the_header_ends_rests_and_restarts_it() {
    let asked = Asked::default();
    let (spawns, ends, rests, revives) = (asked.clone(), asked.clone(), asked.clone(), asked.clone());
    let live = daemon(move |server| {
        server.handle::<SessionsSpawnOn>(move |input: SpawnOn| {
            spawns.note("sessions.spawnOn", &input);
            futures::future::ready(Ok(SpawnAnswer { id: "s-new-wren".to_owned(), fallback_from: None }))
        });
        server.handle::<memory::Machines>(|_: NoInput| futures::future::ready(Ok(here_is_mac())));
        server.handle::<sessions::Delete>(move |input: SessionsAbortInput| {
            ends.note("sessions.delete", &input);
            futures::future::ready(Ok(Empty {}))
        });
        server.handle::<sessions::Rest>(move |input: SessionsRestInput| {
            rests.note("sessions.rest", &input);
            futures::future::ready(Ok(Empty {}))
        });
        server.handle::<sessions::Revive>(move |input: SessionsReviveInput| {
            revives.note("sessions.revive", &input);
            futures::future::ready(Ok(Empty {}))
        });
    })
    .await;
    let wren = session("s-new-wren");

    let started =
        live.link.start(Starting { scarf: &ScarfId::parse("painter").unwrap(), garden: &ERRANDS, on: None, model: None }, "paint the fence blue please").await;
    live.link.press(&wren, &Verb::Restart).await.unwrap();
    live.link.press(&wren, &Verb::Revive).await.unwrap();
    live.link.press(&wren, &Verb::End).await.unwrap();
    let pinned = live.link.press(&wren, &Verb::Pin("careful".to_owned())).await;
    live.link.press(&wren, &Verb::Reload).await.unwrap();
    let chosen = OfferedModel { program: "pi".to_owned(), model: "anthropic/claude-sonnet".to_owned() };
    live.link.start(Starting { scarf: &ScarfId::parse("painter").unwrap(), garden: &ERRANDS, on: None, model: Some(&chosen) }, "paint the shed").await.unwrap();

    assert_eq!(started, Ok(wren));
    let calls = asked.all();
    assert_eq!(
        calls.iter().map(|(name, _)| *name).collect::<Vec<_>>(),
        ["sessions.spawnOn", "sessions.rest", "sessions.revive", "sessions.revive", "sessions.delete", "sessions.rest", "sessions.revive", "sessions.spawnOn"]
    );
    assert_eq!(calls[6].1["then"], "words", "a reload tells the program nothing");
    assert_eq!(calls[7].1["spawn"]["conversation"]["program"], "pi");
    assert_eq!(calls[7].1["spawn"]["conversation"]["model"]["modelId"], "anthropic/claude-sonnet");
    assert_eq!(calls[0].1["machine"], "mac");
    assert_eq!(calls[0].1["garden"], "errands");
    assert_eq!(calls[0].1["spawn"]["stationId"], "painter");
    assert_eq!(calls[0].1["spawn"]["displayName"], "paint the fence blue");
    assert_eq!(calls[0].1["spawn"]["conversation"]["prompt"], "paint the fence blue please");
    assert_eq!(calls[2].1["then"], "continue", "a restart carries on what it cuts off");
    assert_eq!(calls[3].1["then"], "words", "a revive waits for words");
    assert!(pinned.is_err(), "a verb the daemon does not serve was answered");
}

#[tokio::test]
async fn the_header_renames_from_the_revision_it_read_moves_pins_and_unpins_and_reads_what_hosts_the_session() {
    let asked = Asked::default();
    let (renames, moves, pins, unpins) = (asked.clone(), asked.clone(), asked.clone(), asked.clone());
    let live = daemon(move |server| {
        server.handle::<sessions::Rename>(move |input: tend_wire::r#gen::types::SessionsRenameInput| {
            renames.note("sessions.rename", &input);
            futures::future::ready(Ok(Empty {}))
        });
        server.handle::<sessions::Move>(move |input: tend_wire::r#gen::types::SessionsMoveInput| {
            moves.note("sessions.move", &input);
            futures::future::ready(Ok(Empty {}))
        });
        server.handle::<sessions::Pin>(move |input: tend_wire::r#gen::types::SessionsPinInput| {
            pins.note("sessions.pin", &input);
            futures::future::ready(Ok(Empty {}))
        });
        server.handle::<sessions::Unpin>(move |input: SessionsAbortInput| {
            unpins.note("sessions.unpin", &input);
            futures::future::ready(Err(refused("That session is not pinned.")))
        });
        server.handle::<tend_wire::next::SessionsHosting>(|input: SessionOf| {
            futures::future::ready(Ok(tend_wire::next::SessionHosting {
                display_name: format!("{} renamed", input.session),
                identity_revision: 4,
                alive: true,
                scarf: ScarfId::parse("builder").unwrap(),
                pinned: Some("agents".to_owned()),
                ladders: vec!["agents".to_owned()],
                worktree: false,
                gated: true,
            }))
        });
    })
    .await;
    let wren = session("s-new-wren");

    live.link.press(&wren, &Verb::Rename { name: "Refund builder".to_owned(), revision: 4 }).await.unwrap();
    live.link.press(&wren, &Verb::ChangeScarf(ScarfId::parse("checker").unwrap())).await.unwrap();
    live.link.press(&wren, &Verb::Pin("agents".to_owned())).await.unwrap();
    let unpinned = live.link.press(&wren, &Verb::Unpin).await;
    let hosting = live.link.hosting(&wren).await.unwrap();

    let calls = asked.all();
    assert_eq!(calls.iter().map(|(name, _)| *name).collect::<Vec<_>>(), ["sessions.rename", "sessions.move", "sessions.pin", "sessions.unpin"]);
    assert_eq!(calls[0].1, json!({ "id": "s-new-wren", "expectedIdentityRevision": 4, "displayName": "Refund builder" }));
    assert_eq!(calls[1].1, json!({ "id": "s-new-wren", "stationId": "checker" }));
    assert_eq!(calls[2].1, json!({ "id": "s-new-wren", "ladder": "agents" }));
    assert_eq!(unpinned, Err("That session is not pinned.".to_owned()), "the daemon's refusal reaches the header in its words");
    assert_eq!((hosting.display_name.as_str(), hosting.identity_revision), ("s-new-wren renamed", 4));
}

#[tokio::test]
async fn a_new_agent_on_a_linked_machine_is_spawned_there_and_new_agent_offers_each_linked_machine() {
    let asked = Asked::default();
    let spawns = asked.clone();
    let live = daemon(move |server| {
        server.handle::<SessionsSpawnOn>(move |input: SpawnOn| {
            spawns.note("sessions.spawnOn", &input);
            futures::future::ready(Ok(SpawnAnswer { id: "s-far-wren".to_owned(), fallback_from: None }))
        });
        server.handle::<MachinesLinks>(|_: NoInput| {
            futures::future::ready(Ok(vec![MachineLink { machine: "devbox".to_owned(), link: LinkState::Connected, seen: None }]))
        });
    })
    .await;

    let machines = live.link.machines().await;
    let started =
        live.link.start(Starting { scarf: &ScarfId::parse("painter").unwrap(), garden: &ERRANDS, on: Some("devbox"), model: None }, "paint the shed").await;

    assert_eq!(machines, Ok(vec!["devbox".to_owned()]));
    assert_eq!(started, Ok(session("s-far-wren")));
    let calls = asked.all();
    assert_eq!(calls.iter().map(|(name, _)| *name).collect::<Vec<_>>(), ["sessions.spawnOn"]);
    assert_eq!(calls[0].1["machine"], "devbox");
    assert_eq!(calls[0].1["garden"], "errands");
    assert_eq!(calls[0].1["spawn"]["stationId"], "painter");
    assert_eq!(calls[0].1["spawn"]["conversation"]["prompt"], "paint the shed");
}

#[tokio::test]
async fn an_answer_says_until_when_undo_lasts_and_undo_takes_it_back() {
    let asked = Asked::default();
    let (answers, undos) = (asked.clone(), asked.clone());
    let until = At::constant(1_767_603_700, 0);
    let live = daemon(move |server| {
        server.handle::<AsksAnswer>(move |input: Answering| {
            answers.note("asks.answer", &input);
            let answered = Answered { ask: input.ask, by: AnsweredBy::Person, at: At::constant(1_767_603_690, 0), values: input.values, undo_until: until };
            futures::future::ready(Ok(answered))
        });
        server.handle::<AsksUndo>(move |input: UndoOf| {
            undos.note("asks.undo", &input);
            futures::future::ready(Ok(Done::new("undone", input.ask.to_string())))
        });
    })
    .await;
    let ask = Data::fixture().asks[0].clone();

    let answered =
        live.link.answer(&Answer { ask: ask.id.clone(), from: Asker::Session(session("s-bold-finch")), values: vec!["yes".to_owned()], secret: false }).await;
    let undone = live.link.undo(&ask.id).await;

    assert_eq!(answered, Ok(until));
    assert_eq!(undone, Ok(()));
    assert_eq!(asked.all(), [("asks.answer", json!({ "ask": ask.id, "values": ["yes"] })), ("asks.undo", json!({ "ask": ask.id }))]);
}

#[tokio::test]
async fn the_desk_lists_and_reads_a_sessions_files_and_shows_each_file_its_agent_reveals() {
    let revealed = Arc::new(Mutex::new(None::<String>));
    let reveals = revealed.clone();
    let live = daemon(move |server| {
        server.handle::<sessions::FilesList>(|input: SessionsFilesListInput| {
            let entries = vec![
                SessionFolderEntry { name: "notes".to_owned(), kind: SessionFolderEntryKind::Folder },
                SessionFolderEntry { name: "plan.md".to_owned(), kind: SessionFolderEntryKind::File },
            ];
            futures::future::ready(Ok(SessionFolderListing::Folder { root: "/w".to_owned(), path: input.path, entries, omitted: 0.into() }))
        });
        server.handle::<sessions::FilesRead>(|input: SessionsFilesReadInput| {
            let stamp = SessionFileStamp { size: 7.into(), modified_ms: 0.into() };
            futures::future::ready(Ok(SessionFileReading::Text { root: "/w".to_owned(), path: input.path, text: "test it".to_owned(), stamp }))
        });
        server.handle::<SessionsRevealed>(move |_: SessionOf| futures::future::ready(Ok(reveals.lock().unwrap().clone())));
    })
    .await;
    let world = FakeWorld::new().world;
    let desk = Desk { link: live.link.clone(), clock: world.clock.clone(), timers: world.timers.clone() };
    let finch = session("s-bold-finch");
    *revealed.lock().unwrap() = Some("notes/plan.md".to_owned());

    let listed = desk.list(&finch, "").await;
    let read = desk.read(&finch, "plan.md").await;
    let first = desk.reveals(&finch).next().await;

    assert_eq!(listed, Ok(vec![Entry { name: "notes".to_owned(), folder: true }, Entry { name: "plan.md".to_owned(), folder: false }]));
    assert_eq!(read, Ok("test it".to_owned()));
    assert_eq!(first.as_deref(), Some("notes/plan.md"));
}

#[tokio::test]
async fn the_desk_writes_a_file_whole_and_reads_its_agents_saved_code_again_as_it_changes() {
    let asked = Asked::default();
    let writes = asked.clone();
    let held = Arc::new(Mutex::new(Vec::<String>::new()));
    let shelf = held.clone();
    let live = daemon(move |server| {
        server.handle::<tend_wire::next::FilesWrite>(move |input: tend_wire::next::FileWrite| {
            writes.note("files.write", &input);
            futures::future::ready(Ok(Done::new("written", input.path)))
        });
        server.handle::<tend_wire::next::CodeHeld>(move |_: SessionOf| {
            let names = shelf.lock().unwrap().clone();
            let saved = names.iter().map(|name| {
                serde_json::from_value(json!({
                    "name": name, "kind": "program", "sha256": "ab", "revision": 1, "savedBy": { "session": "s-bold-finch", "callsign": "bold-finch" },
                    "savedAt": "2026-01-05T09:00:00Z", "runs": null, "source": "async () => 1",
                }))
                .unwrap()
            });
            futures::future::ready(Ok(saved.collect()))
        });
    })
    .await;
    let fake = FakeWorld::new();
    let desk = Desk { link: live.link.clone(), clock: fake.world.clock.clone(), timers: fake.world.timers.clone() };
    let finch = session("s-bold-finch");

    let written = desk.write(&finch, "notes/todo.md", "test it").await;
    let mut saved = desk.saved(&finch);
    let first = saved.next().await.unwrap().unwrap();
    let next = async {
        while fake.clock.sleeping() == 0 {
            tokio::task::yield_now().await;
        }
        held.lock().unwrap().push("todo-page".to_owned());
        fake.clock.advance(tend_app::desktop::live::REVEALS_EVERY);
    };
    let (changed, ()) = futures::join!(saved.next(), next);

    assert_eq!(written, Ok(()));
    assert_eq!(asked.all(), [("files.write", json!({ "session": "s-bold-finch", "path": "notes/todo.md", "text": "test it" }))]);
    assert!(first.is_empty());
    assert_eq!(changed.unwrap().unwrap().iter().map(|code| code.name.as_str()).collect::<Vec<_>>(), ["todo-page"], "the desk reads saved code again");
}

#[tokio::test]
async fn the_refusals_region_lists_and_dismisses_through_d28_and_the_logs_and_reports_regions_read_d7() {
    use tend_app::catalog::logs::Logs;
    use tend_app::catalog::refusals::Refusals;
    use tend_app::catalog::reports::KeptReports;
    let asked = Asked::default();
    let dismisses = asked.clone();
    let record: tend_wire::next::RefusalRecord = serde_json::from_value(json!({
        "check": "chk-1", "session": "s-bold-finch", "garden": "payments", "scarf": "builder", "kind": "tool",
        "subject": "messages.mail", "reason": "mails a stranger", "at": "2026-01-05T08:00:00Z", "dismissed": false,
    }))
    .unwrap();
    let listed = vec![record.clone()];
    let live = daemon(move |server| {
        server.handle::<tend_wire::next::RefusalsList>(move |_: NoInput| futures::future::ready(Ok(listed.clone())));
        server.handle::<tend_wire::next::RefusalsDismiss>(move |input: tend_wire::next::CheckOf| {
            dismisses.note("refusals.dismiss", &input);
            futures::future::ready(Ok(Done::new("dismissed", input.check.to_string())))
        });
        server.handle::<tend_wire::r#gen::logs::Groups>(|_: NoInput| {
            futures::future::ready(Ok(tend_wire::r#gen::types::LogsGroupsAnswer { hosts: Vec::new(), unreachable: Vec::new() }))
        });
        server.handle::<tend_wire::next::ReportsKept>(|_: NoInput| {
            futures::future::ready(Ok(vec![tend_wire::next::MachineReports::Unread { machine: "devbox".to_owned(), why: "down".to_owned() }]))
        });
    })
    .await;

    let read = live.link.list().await;
    let dismissed = live.link.dismiss(&record.check).await;
    let groups = live.link.groups().await;
    let reports = live.link.kept().await;

    assert_eq!(read, Ok(vec![record]));
    assert_eq!(dismissed, Ok(()));
    assert_eq!(asked.all(), [("refusals.dismiss", json!({ "check": "chk-1" }))]);
    assert_eq!(groups.map(|answer| answer.hosts.len()), Ok(0));
    assert_eq!(reports, Ok(vec![tend_wire::next::MachineReports::Unread { machine: "devbox".to_owned(), why: "down".to_owned() }]));
}

#[tokio::test]
async fn settings_read_home_s_settings_with_secrets_apart_and_a_write_goes_to_its_owner() {
    let asked = Asked::default();
    let configures = asked.clone();
    let setting = |id: &str, control: Control| ListedSetting {
        setting: Setting { id: id.parse().unwrap(), path: Vec::new(), label: id.to_owned(), value: Value::Null, control },
        chosen: false,
    };
    let listed = vec![setting("painter.repository", Control::Text), setting("painter.token", Control::Secret)];
    let live = daemon(move |server| {
        server.handle::<SettingsList>(move |_: NoInput| futures::future::ready(Ok(listed.clone())));
        server.handle::<stations::Configure>(move |input: StationsConfigureInput| {
            configures.note("stations.configure", &input);
            futures::future::ready(Ok(Empty {}))
        });
    })
    .await;

    let agents = live.link.section(SettingsSection::Agents).await;
    let secrets = live.link.section(SettingsSection::Secrets).await;
    let written = live.link.write(&"painter.repository".parse().unwrap(), &[], &json!("git@example.com:p/fence.git")).await;
    let models = live.link.section(SettingsSection::Models).await;

    let ids = |view: Result<SectionView, String>| match view {
        Ok(SectionView::Agents(settings) | SectionView::Settings(settings) | SectionView::Appearance(settings)) => {
            settings.into_iter().map(|s| s.setting.id.to_string()).collect::<Vec<_>>()
        }
        other => panic!("{other:?}"),
    };
    assert_eq!(ids(agents), ["painter.repository"]);
    assert_eq!(ids(secrets), ["painter.token"]);
    assert_eq!(written, Ok(()));
    assert_eq!(asked.all(), [("stations.configure", json!({ "name": "painter", "values": { "repository": "git@example.com:p/fence.git" } }))]);
    assert!(models.is_err(), "a section the daemon does not serve read as served");
}

#[tokio::test]
async fn a_board_reads_each_page_its_agent_drew_and_the_threads_on_them() {
    let body = PageBody::Html("<p id=\"total\">42</p>".to_owned());
    let thread = Thread {
        id: ThreadId::parse("t-1").unwrap(),
        session: session("s-bold-finch"),
        page: PageId::parse("report").unwrap(),
        element: "#total".to_owned(),
        quote: "42".to_owned(),
        body: "is this net?".to_owned(),
        replies: Vec::new(),
        resolved: false,
        mark: None,
    };
    let (page, kept) = (body.clone(), thread.clone());
    let live = daemon(move |server| {
        server.handle::<BoardsPages>(move |of: BoardOf| {
            let mine = of.board == Subject::Agent(session("s-bold-finch"));
            futures::future::ready(Ok(if mine { BTreeMap::from([(PageId::parse("report").unwrap(), page.clone())]) } else { BTreeMap::new() }))
        });
        server.handle::<CommentsThreads>(move |of: BoardOf| {
            let mine = of.board == Subject::Agent(session("s-bold-finch"));
            futures::future::ready(Ok(if mine { vec![kept.clone()] } else { Vec::new() }))
        });
    })
    .await;

    let (filled, _) = data(&live.link, &board()).await;

    let pages: Vec<_> = filled.pages.iter().map(|p| (p.session.as_str(), p.page.as_str(), p.body.clone())).collect();
    assert_eq!(pages, [("s-bold-finch", "report", body)]);
    assert_eq!(filled.threads, [thread]);
}

#[tokio::test]
async fn a_send_hands_each_recipient_its_letter_and_reply_and_resolve_name_their_thread() {
    let asked = Asked::default();
    let (sends, replies, resolves) = (asked.clone(), asked.clone(), asked.clone());
    let live = daemon(move |server| {
        server.handle::<CommentsSend>(move |input: Sending| {
            sends.note("comments.send", &input);
            futures::future::ready(Ok(Done::new("sent", "t-1")))
        });
        server.handle::<CommentsReply>(move |input: ReplyOn| {
            replies.note("comments.reply", &input);
            futures::future::ready(Err(refused("t-1 is resolved")))
        });
        server.handle::<CommentsResolve>(move |input: ThreadOf| {
            resolves.note("comments.resolve", &input);
            futures::future::ready(Ok(Done::new("resolved", input.thread.to_string())))
        });
    })
    .await;
    let draft = Draft {
        id: 7,
        to: session("s-bold-finch"),
        page: PageId::parse("report").unwrap(),
        element: "#total".to_owned(),
        quote: "42".to_owned(),
        body: "is this net?".to_owned(),
        mark: None,
    };
    let thread = ThreadId::parse("t-1").unwrap();

    let kept = outbox::send(&live.link, vec![draft]).await;
    let replied = live.link.reply(&thread, "gross").await;
    let resolved = live.link.resolve(&thread).await;

    assert_eq!(kept, outbox::Kept::default(), "a delivered letter keeps no draft");
    assert_eq!(replied, Err("t-1 is resolved".to_owned()));
    assert_eq!(resolved, Ok(()));
    let comment = json!({ "page": "report", "element": "#total", "quote": "42", "body": "is this net?", "mark": null });
    assert_eq!(
        asked.all(),
        [
            ("comments.send", json!({ "letter": { "comments": { "to": "s-bold-finch", "comments": [comment] } } })),
            ("comments.reply", json!({ "thread": "t-1", "body": "gross" })),
            ("comments.resolve", json!({ "thread": "t-1" })),
        ]
    );
}

#[tokio::test]
async fn every_port_says_why_while_the_app_has_no_daemon() {
    let link = Link::default();

    assert_eq!(link.recent(&session("s-bold-finch")).await.err().as_deref(), Some("Tend is not connected to its local service yet."));
}

fn errands_goal(starts: Option<Link>) -> common::El {
    use std::rc::Rc;

    use tend_app::catalog::conversation::composer::{ComposerPorts, draft_store};
    use tend_app::catalog::goal::{ShowGoal, ShowGoalProps};
    use tend_view::BoardPath;

    let world = FakeWorld::new().world;
    let ports = ComposerPorts {
        turns: Rc::new(Link::default()),
        drafts: draft_store(world.files.clone(), "/app/drafts".into()),
        clock: world.clock,
        timers: world.timers,
    };
    common::render_in(ShowGoal, ShowGoalProps { garden: ERRANDS }, Data::fixture(), BoardPath::home(), move |dom| {
        dom.provide_root_context(ports);
        if let Some(starts) = starts {
            dom.provide_root_context(Rc::new(starts) as Rc<dyn Starts>);
        }
    })
}

#[test]
fn errands_offers_a_new_agent_press_where_the_root_can_start_one_and_no_popover() {
    let offered = errands_goal(Some(Link::default()));
    let without = errands_goal(None);

    assert!(offered.tagged("details").is_empty() && offered.tagged("form").is_empty(), "New agent opens a draft, never a popover");
    assert_eq!(offered.with("data-new-agent").len(), 1);
    assert!(without.with("data-new-agent").is_empty(), "a Goal with no way to start an agent offered one");
}

// traces: A20 keep "Settings › Models edits each scarf's fence beside the ladders"
#[tokio::test]
async fn models_appearance_and_health_read_what_the_daemon_serves_and_appearance_is_not_among_agents_settings() {
    use tend_app::catalog::health::{GroupKind, HealthReads};
    use tend_wire::next::{AutomationsHeld, Health, HealthGroup, HealthKind, HealthShow, LadderView, ModelsShow, ModelsView};

    let listed = |id: &str| ListedSetting {
        setting: Setting { id: id.parse().unwrap(), path: Vec::new(), label: id.to_owned(), value: json!("light"), control: Control::Text },
        chosen: true,
    };
    let settings = vec![listed("painter.repository"), listed("appearance.mode")];
    let models = ModelsView {
        ladders: vec![LadderView { name: "agents".to_owned(), rungs: vec!["pi · own sign-in".to_owned()], serves: vec!["builder".parse().unwrap()] }],
        fences: Vec::new(),
        offered: vec!["pi: anthropic/claude-sonnet".to_owned()],
    };
    let at: At = "2026-01-05T08:40:00Z".parse().unwrap();
    let group = HealthGroup {
        kind: HealthKind::Warning,
        reason: "boot".to_owned(),
        subject: "sessions".to_owned(),
        count: 2,
        first: at,
        last: at,
        words: "cut off".to_owned(),
    };
    let health = Health {
        build: "b-live".to_owned(),
        links: vec![MachineLink { machine: "devbox".to_owned(), link: LinkState::Connected, seen: None }],
        groups: vec![group],
    };
    let served = models.clone();
    let live = daemon(move |server| {
        server.handle::<SettingsList>(move |_: NoInput| futures::future::ready(Ok(settings.clone())));
        server.handle::<ModelsShow>(move |_: NoInput| futures::future::ready(Ok(served.clone())));
        server.handle::<HealthShow>(move |_: NoInput| futures::future::ready(Ok(health.clone())));
        server.handle::<AutomationsHeld>(|_: NoInput| futures::future::ready(Ok(vec!["Lander: start reviewer".to_owned()])));
    })
    .await;

    let ids = |view: Result<SectionView, String>| match view {
        Ok(SectionView::Agents(settings) | SectionView::Settings(settings) | SectionView::Appearance(settings)) => {
            settings.into_iter().map(|s| s.setting.id.to_string()).collect::<Vec<_>>()
        }
        other => panic!("{other:?}"),
    };
    assert_eq!(ids(live.link.section(SettingsSection::Agents).await), ["painter.repository"]);
    assert_eq!(ids(live.link.section(SettingsSection::Appearance).await), ["appearance.mode"]);
    assert_eq!(live.link.section(SettingsSection::Models).await, Ok(SectionView::Models(models)));
    let shown = live.link.health().await.unwrap();
    assert_eq!((shown.build.as_str(), shown.links[0].machine.as_str(), shown.groups[0].kind), ("b-live", "devbox", GroupKind::Warning));
    assert_eq!(shown.held, ["Lander: start reviewer"]);
}
