#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::time::Duration;

use jiff::tz::{self, TimeZone};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tend_wire::Procedure;
use tend_wire::r#gen::{self, Visit};
use tend_wire::next::{
    Answer, Answered, Ask, AskOption, Asker, AsksUndo, At, BoardFilter, BoardsFilter, BoardsSaveFilter, CodeTendy, Condition, Control, Done, Face, Fill,
    Filter, Garden, Hand, HoldLine, Landing, LandingReason, Letter, LinkState, ListedSetting, MachineFault, MachineLink, MachineReason, MachinesLinks, Mark,
    MemoryConfigure, MemoryFloor, ModelChoice, ModelId, NewComment, PageBody, PageId, Point, ProgramName, Prose, Rect, Refusal, RefusalKind, RefusalRecord,
    Reply, ScarfId, ScarfInfo, SessionId, SessionsHoldings, SessionsStorage, Setting, SettingId, SettingsList, SkillName, StorageLine, Subject, Template,
    TendyId, Thread, ThreadId, Until, UsageLimitNote, View, Waits, WorkState, closest,
};

fn at(text: &str) -> At {
    text.parse().unwrap()
}

fn fixture(name: &str) -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/next").join(name);
    serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap()
}

/// Decodes every example in a fixture as `T` and encodes it back to the same JSON.
fn round_trips<T: Serialize + DeserializeOwned>(name: &str) -> usize {
    let Value::Array(examples) = fixture(name) else { panic!("{name} is not a list") };
    for example in &examples {
        let shape: T = serde_json::from_value(example.clone()).unwrap_or_else(|error| panic!("{name}: {example} does not decode: {error}"));
        assert_eq!(&serde_json::to_value(&shape).unwrap(), example, "{name} does not encode back to its fixture");
    }
    examples.len()
}

#[test]
fn every_fixture_decodes_into_its_shape_and_encodes_back_unchanged() {
    let counts = [
        round_trips::<Template>("template.json"),
        round_trips::<View>("view.json"),
        round_trips::<WorkState>("work-state.json"),
        round_trips::<LinkState>("link-state.json"),
        round_trips::<Answer>("answer.json"),
        round_trips::<Hand>("hand.json"),
        round_trips::<Ask>("ask.json"),
        round_trips::<Answered>("answered.json"),
        round_trips::<Landing>("landing.json"),
        round_trips::<RefusalRecord>("refusal-record.json"),
        round_trips::<Garden>("garden.json"),
        round_trips::<ScarfInfo>("scarf-info.json"),
        round_trips::<CodeTendy>("code-tendy.json"),
        round_trips::<HoldLine>("hold-line.json"),
        round_trips::<ListedSetting>("listed-setting.json"),
        round_trips::<MachineLink>("machine-link.json"),
        round_trips::<StorageLine>("storage-line.json"),
        round_trips::<Filter>("filter.json"),
        round_trips::<UsageLimitNote>("usage-limit-note.json"),
    ];
    assert!(counts.iter().all(|count| *count > 0));
}

/// Each procedure visited, by name, with whether its input refused a field it does not name.
struct Refusing(Vec<(&'static str, bool)>);

impl Visit for Refusing {
    fn visit<P: Procedure>(&mut self) {
        let refused = serde_json::from_str::<P::Input>(r#"{"zzStray": 1}"#).is_err_and(|error| error.to_string().contains("unknown field `zzStray`"));
        self.0.push((P::NAME, refused));
    }
}

// traces: C1 not "KI-28"
#[test]
fn a_procedure_the_gardens_model_adds_refuses_a_field_it_does_not_name_and_shares_no_name_with_a_generated_one() {
    let mut added = Refusing(Vec::new());
    added.visit::<SettingsList>();
    added.visit::<MachinesLinks>();
    added.visit::<SessionsStorage>();
    added.visit::<MemoryConfigure>();
    added.visit::<BoardsSaveFilter>();
    added.visit::<BoardsFilter>();
    added.visit::<AsksUndo>();
    added.visit::<SessionsHoldings>();
    added.visit::<tend_wire::next::TemplatesList>();
    added.visit::<tend_wire::next::TemplatesWrite>();
    added.visit::<tend_wire::next::GardensStart>();
    added.visit::<tend_wire::next::GardensList>();
    added.visit::<tend_wire::next::GardensCreate>();
    added.visit::<tend_wire::next::GardensEnd>();
    added.visit::<tend_wire::next::GardensKeepOpen>();
    added.visit::<tend_wire::next::GardensSafety>();
    added.visit::<tend_wire::next::GardensSettings>();
    added.visit::<tend_wire::next::SettingsWrite>();
    added.visit::<tend_wire::next::GardensSuggestions>();
    added.visit::<tend_wire::next::GardensAccept>();
    added.visit::<tend_wire::next::GardensDismiss>();
    added.visit::<tend_wire::next::ScarvesList>();
    added.visit::<tend_wire::next::TendiesList>();
    added.visit::<tend_wire::next::TendiesStart>();
    added.visit::<tend_wire::next::TendiesPress>();
    added.visit::<tend_wire::next::MachinesPress>();
    added.visit::<tend_wire::next::TendiesStop>();
    added.visit::<tend_wire::next::SessionsState>();
    added.visit::<tend_wire::next::SessionsLanded>();
    added.visit::<tend_wire::next::BoardsDrawn>();
    added.visit::<tend_wire::next::BoardsPresence>();
    added.visit::<tend_wire::next::BoardsLook>();
    added.visit::<tend_wire::next::BoardsCaptureListen>();
    added.visit::<tend_wire::next::BoardsCaptureAnswer>();
    added.visit::<tend_wire::next::ReportsKept>();
    added.visit::<tend_wire::next::AsksList>();
    added.visit::<tend_wire::next::AsksAnswer>();
    added.visit::<tend_wire::next::RefusalsList>();
    added.visit::<tend_wire::next::RefusalsDismiss>();
    added.visit::<tend_wire::next::SessionsHosting>();
    added.visit::<tend_wire::next::FilesWrite>();
    added.visit::<tend_wire::next::SessionsRevealed>();
    added.visit::<tend_wire::next::RunsList>();
    added.visit::<tend_wire::next::RunsCancel>();
    added.visit::<tend_wire::next::WorkflowsRun>();
    added.visit::<tend_wire::next::WorkflowsView>();
    added.visit::<tend_wire::next::CodeHeld>();
    added.visit::<tend_wire::next::SessionsSpawnOn>();
    added.visit::<tend_wire::next::BoardsPages>();
    added.visit::<tend_wire::next::CommentsSend>();
    added.visit::<tend_wire::next::CommentsReply>();
    added.visit::<tend_wire::next::CommentsResolve>();
    added.visit::<tend_wire::next::CommentsThreads>();
    let mut generated = Refusing(Vec::new());
    r#gen::each(&mut generated);

    assert_eq!(
        added.0,
        [
            ("settings.list", true),
            ("machines.links", true),
            ("sessions.storage", true),
            ("memory.configure", true),
            ("boards.saveFilter", true),
            ("boards.filter", true),
            ("asks.undo", true),
            ("sessions.holdings", true),
            ("templates.list", true),
            ("templates.write", true),
            ("gardens.start", true),
            ("gardens.list", true),
            ("gardens.create", true),
            ("gardens.end", true),
            ("gardens.keepOpen", true),
            ("gardens.safety", true),
            ("gardens.settings", true),
            ("settings.write", true),
            ("gardens.suggestions", true),
            ("gardens.accept", true),
            ("gardens.dismiss", true),
            ("scarves.list", true),
            ("tendies.list", true),
            ("tendies.start", true),
            ("tendies.press", true),
            ("machines.press", true),
            ("tendies.stop", true),
            ("sessions.state", true),
            ("sessions.landed", true),
            ("boards.drawn", true),
            ("boards.presence", true),
            ("boards.look", true),
            ("boards.captureListen", true),
            ("boards.captureAnswer", true),
            ("reports.kept", true),
            ("asks.list", true),
            ("asks.answer", true),
            ("refusals.list", true),
            ("refusals.dismiss", true),
            ("sessions.hosting", true),
            ("files.write", true),
            ("sessions.revealed", true),
            ("runs.list", true),
            ("runs.cancel", true),
            ("workflows.run", true),
            ("workflows.view", true),
            ("code.held", true),
            ("sessions.spawnOn", true),
            ("boards.pages", true),
            ("comments.send", true),
            ("comments.reply", true),
            ("comments.resolve", true),
            ("comments.threads", true),
        ]
    );
    let taken: BTreeSet<&str> = generated.0.iter().map(|(name, _)| *name).collect();
    assert!(added.0.iter().all(|(name, _)| !taken.contains(name)), "a procedure the Gardens model adds takes a generated one's name");
}

#[test]
fn a_memory_floor_names_its_bytes_or_null_for_a_quarter_of_the_machine_and_one_naming_neither_is_refused() {
    let set = MemoryFloor { machine: "devbox".to_owned(), floor_bytes: Some(4_000_000_000) };
    let quarter = MemoryFloor { machine: "devbox".to_owned(), floor_bytes: None };

    assert_eq!(serde_json::to_value(&set).unwrap(), json!({ "machine": "devbox", "floorBytes": 4_000_000_000_u64 }));
    assert_eq!(serde_json::to_value(&quarter).unwrap(), json!({ "machine": "devbox", "floorBytes": null }));
    assert_eq!(serde_json::from_value::<MemoryFloor>(json!({ "machine": "devbox", "floorBytes": null })).unwrap(), quarter);
    for unnamed in [json!({ "machine": "devbox" }), json!({ "machine": "devbox", "floorBytes": -1 }), json!({ "machine": "devbox", "floorBytes": 1.5 })] {
        assert!(serde_json::from_value::<MemoryFloor>(unnamed.clone()).is_err(), "{unnamed} decoded");
    }
}

#[test]
fn a_board_s_filter_is_saved_whole_with_its_words_values_and_choices_and_a_save_leaving_any_out_is_refused() {
    let asks = json!({ "text": "", "clauses": { "session": ["s-calm-otter"] }, "options": { "group": "session", "sort": "newest" } });
    let save: BoardFilter = serde_json::from_value(json!({ "board": { "garden": "refunds" }, "filter": asks.clone() })).unwrap();

    let filter = Filter {
        text: String::new(),
        clauses: BTreeMap::from([("session".to_owned(), vec!["s-calm-otter".to_owned()])]),
        options: BTreeMap::from([("group".to_owned(), "session".to_owned()), ("sort".to_owned(), "newest".to_owned())]),
    };
    assert_eq!(save, BoardFilter { board: Subject::Garden("refunds".parse().unwrap()), filter });
    for left_out in ["text", "clauses", "options"] {
        let mut partial = asks.clone();
        partial.as_object_mut().unwrap().remove(left_out);
        assert!(serde_json::from_value::<BoardFilter>(json!({ "board": "home", "filter": partial })).is_err(), "a filter without its {left_out} was saved");
    }
}

#[test]
fn a_session_or_a_code_tendy_asks_as_itself_and_no_other_hand_asks() {
    let (session, tendy): (SessionId, TendyId) = ("s-quiet-heron".parse().unwrap(), "lander".parse().unwrap());

    assert_eq!(Asker::of(&Hand::Session(session.clone())), Some(Asker::Session(session)));
    assert_eq!(Asker::of(&Hand::Tendy(tendy.clone())), Some(Asker::Tendy(tendy)));
    for hand in [Hand::Person, Hand::Tend, Hand::Machine("devbox".to_owned())] {
        assert_eq!(Asker::of(&hand), None, "{hand:?} asked");
    }
}

#[test]
fn a_hold_line_that_says_more_than_its_shape_does_not_decode() {
    for line in [json!({ "held": { "lease": "00000000-0000-4000-8000-000000000000" } }), json!({ "waiting": { "working": 1, "remote": 0 } })] {
        assert!(serde_json::from_value::<HoldLine>(line.clone()).is_err(), "{line} decoded");
    }
}

/// The kind of every entry in `value` that reads as one, nested entries included.
fn kinds_read(value: &Value, kinds: &mut BTreeSet<&'static str>) {
    match value {
        Value::Array(items) => items.iter().for_each(|item| kinds_read(item, kinds)),
        Value::Object(fields) => {
            kinds.extend(View::from_value(value.clone()).kind());
            fields.values().for_each(|field| kinds_read(field, kinds));
        }
        _ => {}
    }
}

#[test]
fn every_view_kind_has_an_example_and_an_unknown_one_stays_visible() {
    let Value::Array(examples) = fixture("view.json") else { panic!("not a list") };
    let mut kinds = BTreeSet::new();
    examples.iter().for_each(|example| kinds_read(example, &mut kinds));
    for kind in [
        "stack",
        "row",
        "card",
        "heading",
        "prose",
        "list",
        "chip",
        "face",
        "grid",
        "ask",
        "note",
        "progress",
        "board",
        "conversation",
        "desk",
        "setting",
        "press",
        "timeLeft",
        "opens",
        "page",
        "word",
    ] {
        assert!(kinds.contains(kind), "no {kind} in view.json reads as one");
    }
    assert!(examples.into_iter().any(|example| matches!(View::from_value(example), View::Unknown(_))));
}

#[test]
fn a_settings_field_writes_only_what_it_can_make_and_a_json_field_any_value() {
    let theme = Control::Select { options: vec!["light".to_owned(), "dark".to_owned()] };
    let week = json!({ "zone": "America/Los_Angeles", "days": [1, 2, 3, 4, 5], "start": 9, "end": 18 });

    assert!(theme.can_write(&json!("dark")) && !theme.can_write(&json!("dusk")));
    assert!(Control::Toggle.can_write(&json!(true)) && !Control::Toggle.can_write(&json!("true")));
    assert!(Control::Text.can_write(&json!("9")) && !Control::Text.can_write(&week));
    assert!(Control::Secret.can_write(&json!("k-123")) && !Control::Secret.can_write(&json!(123)));
    assert!([week, json!(4), json!(["seed.sql"]), json!("UTC")].iter().all(|value| Control::Json.can_write(value)));
}

fn place(keys: &[&str]) -> Vec<String> {
    keys.iter().map(|key| (*key).to_owned()).collect()
}

#[test]
fn a_write_sets_the_place_its_path_names_and_leaves_the_rest_of_the_setting_as_it_was() {
    let columns = json!({ "build": { "auto": true, "scarf": "builder" }, "ship": { "auto": true, "scarf": "shipper" } });

    let off = Setting::write(columns.clone(), &place(&["build", "auto"]), json!(false));
    let whole = Setting::write(columns, &[], json!({ "ship": { "auto": false, "scarf": "shipper" } }));

    assert_eq!(off, Some(json!({ "build": { "auto": false, "scarf": "builder" }, "ship": { "auto": true, "scarf": "shipper" } })));
    assert_eq!(whole, Some(json!({ "ship": { "auto": false, "scarf": "shipper" } })));
}

#[test]
fn a_write_never_makes_a_place_the_setting_does_not_hold() {
    let columns = json!({ "build": { "auto": true, "scarf": "builder" }, "steps": ["build"] });

    for keys in [&["deploy", "auto"][..], &["build", "when"], &["build", "auto", "on"], &["steps", "0"]] {
        assert_eq!(Setting::write(columns.clone(), &place(keys), json!(true)), None, "{keys:?} made a place");
    }
}

#[test]
fn a_setting_drawn_without_the_place_it_edits_is_the_cant_show_this_box() {
    let drawn = json!({ "kind": "setting", "id": "plan.columns", "label": "Auto", "value": true, "control": "toggle" });

    assert_eq!(View::from_value(drawn.clone()), View::Unknown(drawn));
}

// traces: C2 keep "Landing.until tells an at-time from \"checking until it answers\" and \"until you sign in\""
#[test]
fn until_words_tell_an_at_time_from_checking_and_from_sign_in() {
    let now = at("2026-10-28T09:00:00Z");
    let utc = TimeZone::UTC;
    assert_eq!(Until::At(at("2026-10-28T14:10:00Z")).words(now, &utc), "free again at 14:10");
    assert_eq!(Until::Checking.words(now, &utc), "checking until it answers");
    assert_eq!(Until::SignIn.words(now, &utc), "until you sign in");
}

// traces: C2 keep "an at-time renders on the person's clock"
#[test]
fn an_at_time_renders_on_the_persons_clock_with_the_day_when_it_is_not_today_there() {
    let now = at("2026-10-28T23:30:00Z");
    let then = Until::At(at("2026-10-29T01:10:00Z"));
    assert_eq!(then.words(now, &TimeZone::UTC), "free again Oct 29 at 01:10");
    assert_eq!(then.words(now, &TimeZone::fixed(tz::offset(-4))), "free again at 21:10");
    assert_eq!(then.words(now, &TimeZone::fixed(tz::offset(9))), "free again at 10:10");
}

fn landing(reason: LandingReason, until: Until) -> Landing {
    let choice = |program: &str, model: &str| ModelChoice { program: ProgramName::parse(program).unwrap(), model: ModelId::parse(model).unwrap() };
    Landing { requested: choice("claude-code", "opus"), landed: choice("pi", "deepseek"), reason, until }
}

// traces: C2 not "KI-12"
#[test]
fn a_landing_carries_no_wording_of_its_own_and_renders_one_sentence() {
    let mut record = serde_json::to_value(landing(LandingReason::BudgetSpent, Until::SignIn)).unwrap();
    record["words"] = json!("free again soon");
    assert!(serde_json::from_value::<Landing>(record).is_err(), "a landing with its own wording decoded");
    let spent = landing(LandingReason::BudgetSpent, Until::At(at("2026-10-28T14:10:00Z")));
    assert_eq!(
        spent.words(at("2026-10-28T09:00:00Z"), &TimeZone::UTC),
        "on pi deepseek because claude-code opus has spent its usage limit, free again at 14:10"
    );
}

// traces: C2 keep "A usage limit's note names the account, the provider's reason and what Tend did, on the person's clock (eebe895740)"
#[test]
fn a_usage_limit_note_names_the_account_the_reason_and_what_tend_did_on_the_persons_clock() {
    let Value::Array(notes) = fixture("usage-limit-note.json") else { panic!("a list") };
    let notes: Vec<UsageLimitNote> = notes.into_iter().map(|note| serde_json::from_value(note).unwrap()).collect();
    let now = at("2026-10-28T12:00:00Z");

    let words: Vec<String> = notes.iter().map(|note| note.words(now, &TimeZone::fixed(tz::offset(-3)))).collect();

    assert_eq!(
        words,
        [
            "work hit its five-hour usage limit (You've hit your limit); held, free again at 11:10.",
            "work hit its spend limit; moved to pi · deepseek/flash on second.",
            "claude-code's own sign-in hit its usage limit; held, checking until it answers.",
        ]
    );
}

// traces: C2 not "KI-3"
#[test]
fn a_done_answer_names_what_happened_and_one_that_says_nothing_does_not_decode() {
    for empty in [json!({}), json!(null), json!(true), json!([]), json!(""), json!(3)] {
        assert!(serde_json::from_value::<Answer>(json!({ "done": empty })).is_err(), "{empty} decoded as a success");
    }
    assert!(serde_json::from_value::<Answer>(json!({ "ok": true })).is_err());
    let sent = Answer::Done(Done::new("sent", "3 files").with("to", "quiet-heron"));
    assert_eq!(serde_json::to_value(&sent).unwrap(), json!({ "done": { "sent": "3 files", "to": "quiet-heron" } }));
    let Answer::Done(done) = &sent else { unreachable!() };
    assert_eq!(Value::Object(done.fields().clone()), json!({ "sent": "3 files", "to": "quiet-heron" }));
    assert_eq!(serde_json::from_value::<Answer>(json!({ "done": { "sent": "3 files", "to": "quiet-heron" } })).unwrap(), sent);
}

#[test]
fn an_answer_reads_as_its_done_and_one_that_waits_or_was_refused_comes_back_whole() {
    let done = Done::new("landed", 1);
    let waits = Answer::Queued(Condition { waits_for: "the checker to answer again".to_owned(), on: Waits::Gate });
    let refused = Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "lander does not pick gate.ask".to_owned() });

    assert_eq!(Answer::Done(done.clone()).into_done(), Ok(done));
    assert_eq!(waits.clone().into_done(), Err(waits));
    assert_eq!(refused.clone().into_done(), Err(refused));
}

#[test]
fn the_closest_names_are_up_to_three_live_ones_sharing_the_longest_start_first_and_ties_keep_their_order() {
    assert_eq!(closest("coun", ["echo", "check", "counter", "count"]), ["counter", "count", "check"]);
    assert_eq!(closest("helpr", ["planner", "helper"]), ["helper", "planner"]);
    assert!(closest("helpr", []).is_empty());
}

// traces: C2 keep "A machine fault's words name that machine and the procedure, never the caller's own daemon"
#[test]
fn a_machine_fault_names_that_machine_and_the_procedure_never_the_callers_own_daemon() {
    let fault = |reason| MachineFault { id: "devbox".to_owned(), procedure: "boards.present".to_owned(), reason, waited: Duration::from_millis(30_400) };
    let said = [
        (MachineReason::SignedOut, "devbox is signed out, so boards.present did not reach it; sign in to devbox again"),
        (MachineReason::Unreachable, "the link to devbox is down, so boards.present got no answer"),
        (MachineReason::Refused { why: "the checkout is gone".to_owned() }, "devbox refused boards.present: the checkout is gone"),
        (MachineReason::Deadline, "devbox did not answer boards.present within 30 s; it may have run"),
    ];
    for (reason, words) in said {
        assert_eq!(fault(reason).to_string(), words);
    }
}

#[test]
fn a_kind_it_does_not_know_or_cannot_read_is_the_cant_show_this_box() {
    let unknown = json!({ "kind": "sparkline", "points": [1, 2] });
    let unreadable = json!({ "kind": "heading", "text": "Payments" });
    for drawn in [unknown, unreadable, json!("prose"), json!({ "html": "<p>no kind</p>" })] {
        let view: View = serde_json::from_value(drawn.clone()).unwrap();
        assert_eq!(view, View::Unknown(drawn.clone()));
        assert_eq!(serde_json::to_value(&view).unwrap(), drawn, "an unknown entry changed on the way back");
    }
}

// traces: C2 keep "A prose entry carries markdown, never HTML"
#[test]
fn a_prose_entry_carries_markdown_and_one_drawn_with_its_own_html_is_the_cant_show_this_box() {
    let prose = json!({ "kind": "prose", "markdown": "**2** of 6 shipped" });
    assert_eq!(View::from_value(prose), View::Prose(Prose { markdown: "**2** of 6 shipped".to_owned() }));
    for drawn in [json!({ "kind": "prose", "html": "<p>2 of 6</p>" }), json!({ "kind": "prose", "markdown": "2 of 6", "html": "<p>2 of 6</p>" })] {
        assert_eq!(View::from_value(drawn.clone()), View::Unknown(drawn), "a prose drawn with its own HTML decoded");
    }
}

// traces: C2 keep "A drawn face names only its session"
#[test]
fn a_face_names_only_its_session_and_one_drawn_with_a_state_slot_or_callsign_is_the_cant_show_this_box() {
    let face = json!({ "kind": "face", "session": "quiet-heron" });
    assert_eq!(View::from_value(face.clone()), View::Face(Face { session: SessionId::parse("quiet-heron").unwrap() }));
    for (field, value) in [("state", json!({ "state": "idle" })), ("scarfSlot", json!(3)), ("callsign", json!("quiet-heron"))] {
        let mut drawn = face.clone();
        drawn[field] = value;
        assert_eq!(View::from_value(drawn.clone()), View::Unknown(drawn), "a face drawn with its own {field} decoded");
    }
}

#[test]
fn a_fill_is_a_view_or_a_page_by_its_id_with_its_html_or_markdown_body_and_reads_back_as_it_was_kept() {
    let report = |body| Fill::Page { page: PageId::from_static("report"), body };
    let kept = [
        (json!({ "view": { "kind": "prose", "markdown": "2 of 6 shipped" } }), Fill::View(View::Prose(Prose { markdown: "2 of 6 shipped".to_owned() }))),
        (json!({ "page": { "page": "report", "body": { "html": "<h1>Refunds</h1>" } } }), report(PageBody::Html("<h1>Refunds</h1>".to_owned()))),
        (json!({ "page": { "page": "report", "body": { "markdown": "# Refunds" } } }), report(PageBody::Markdown("# Refunds".to_owned()))),
    ];
    for (written, fill) in kept {
        assert_eq!(serde_json::to_value(&fill).unwrap(), written);
        assert_eq!(serde_json::from_value::<Fill>(written).unwrap(), fill);
    }
}

#[test]
fn a_fill_names_no_session_and_one_saying_more_than_a_view_or_a_page_with_its_body_does_not_decode() {
    for said in [
        json!({ "page": { "session": "s-quiet-heron", "page": "report", "body": { "html": "<p>Ready</p>" } } }),
        json!({ "page": { "page": "report", "body": { "svg": "<svg></svg>" } } }),
        json!({ "page": { "page": "report" } }),
        json!({ "view": { "kind": "prose", "markdown": "Ready" }, "page": { "page": "report", "body": { "markdown": "Ready" } } }),
    ] {
        assert!(serde_json::from_value::<Fill>(said.clone()).is_err(), "{said} decoded");
    }
}

const CAUSE: &str = "The queue drops a refund it cannot read";

/// A thread on `#cause` of quiet-heron's report, with a reply from that session and one from the
/// person, pointed at with `mark`.
fn thread_on_cause(mark: Option<Mark>) -> Thread {
    let heron = SessionId::from_static("s-quiet-heron");
    Thread {
        id: ThreadId::from_static("t-1"),
        session: heron.clone(),
        page: PageId::from_static("report"),
        element: "#cause".to_owned(),
        quote: CAUSE.to_owned(),
        body: "Why drop it?".to_owned(),
        replies: vec![Reply { from: Hand::Session(heron), body: "Its amount is blank".to_owned() }, Reply { from: Hand::Person, body: "Hold it".to_owned() }],
        resolved: false,
        mark,
    }
}

#[test]
fn a_thread_travels_with_its_replies_and_its_mark_and_reads_back_as_it_was_kept() {
    let point = |x, y| Point { x, y };
    let marks = [
        (json!(null), None),
        (
            json!({ "arrow": { "from": { "x": 0.0, "y": 12.5 }, "to": { "x": 96.0, "y": 4.0 } } }),
            Some(Mark::Arrow { from: point(0.0, 12.5), to: point(96.0, 4.0) }),
        ),
        (
            json!({ "line": { "from": { "x": 0.0, "y": 30.0 }, "to": { "x": 240.0, "y": 30.0 } } }),
            Some(Mark::Line { from: point(0.0, 30.0), to: point(240.0, 30.0) }),
        ),
        (json!({ "ring": { "x": -4.0, "y": -4.0, "w": 248.5, "h": 40.0 } }), Some(Mark::Ring(Rect { x: -4.0, y: -4.0, w: 248.5, h: 40.0 }))),
        (json!({ "path": [{ "x": 1.0, "y": 2.0 }, { "x": 3.5, "y": 2.25 }] }), Some(Mark::Path(vec![point(1.0, 2.0), point(3.5, 2.25)]))),
    ];
    for (mark, drawn) in marks {
        let kept = json!({
            "id": "t-1",
            "session": "s-quiet-heron",
            "page": "report",
            "element": "#cause",
            "quote": CAUSE,
            "body": "Why drop it?",
            "replies": [{ "from": { "session": "s-quiet-heron" }, "body": "Its amount is blank" }, { "from": "person", "body": "Hold it" }],
            "resolved": false,
            "mark": mark,
        });
        let thread = thread_on_cause(drawn);

        assert_eq!(serde_json::to_value(&thread).unwrap(), kept);
        assert_eq!(serde_json::from_value::<Thread>(kept).unwrap(), thread);
    }
}

/// `kept` with `stray` made to it.
fn strayed(kept: &Value, stray: fn(&mut Value)) -> Value {
    let mut said = kept.clone();
    stray(&mut said);
    said
}

#[test]
fn a_thread_or_its_mark_that_strays_from_its_shape_does_not_decode() {
    let kept = serde_json::to_value(thread_on_cause(None)).unwrap();
    for said in [
        strayed(&kept, |t| t["state"] = json!("sent")),
        strayed(&kept, |t| t["replies"][1]["at"] = json!("2026-01-05T09:00:00Z")),
        strayed(&kept, |t| t["mark"] = json!({ "ring": { "x": 0.0, "y": 0.0, "w": 8.0, "h": 8.0 }, "path": [] })),
        strayed(&kept, |t| t["mark"] = json!({ "arrow": { "from": { "x": 0.0, "y": 0.0 }, "to": { "x": 8.0, "y": 0.0 }, "head": "open" } })),
        strayed(&kept, |t| t["mark"] = json!({ "arrow": { "from": { "x": 0.0, "y": 0.0, "z": 1.0 }, "to": { "x": 8.0, "y": 0.0 } } })),
        strayed(&kept, |t| t["mark"] = json!({ "ring": { "x": 0.0, "y": 0.0, "w": 8.0, "h": 8.0, "r": 4.0 } })),
        strayed(&kept, |t| t["mark"] = json!({ "ring": { "x": 0.0, "y": 0.0, "w": 8.0 } })),
    ] {
        assert!(serde_json::from_value::<Thread>(said.clone()).is_err(), "{said} decoded");
    }
}

/// The comment the person wrote on `#cause`, ringed.
fn comment_on_cause() -> (Value, NewComment) {
    let ring = Rect { x: -4.0, y: -4.0, w: 248.5, h: 40.0 };
    let written = json!({
        "page": "report",
        "element": "#cause",
        "quote": CAUSE,
        "body": "Hold it instead",
        "mark": { "ring": { "x": -4.0, "y": -4.0, "w": 248.5, "h": 40.0 } },
    });
    let comment = NewComment {
        page: PageId::from_static("report"),
        element: "#cause".to_owned(),
        quote: CAUSE.to_owned(),
        body: "Hold it instead".to_owned(),
        mark: Some(Mark::Ring(ring)),
    };
    (written, comment)
}

#[test]
fn a_letter_carries_one_recipients_comments_and_reads_back_as_it_was_sent() {
    let heron = SessionId::from_static("s-quiet-heron");
    let (on_cause, cause) = comment_on_cause();
    let on_step = json!({ "page": "report", "element": "[data-board-step=\"retry\"]", "quote": "Retry", "body": "Twice", "mark": null });
    let step = NewComment {
        page: PageId::from_static("report"),
        element: "[data-board-step=\"retry\"]".to_owned(),
        quote: "Retry".to_owned(),
        body: "Twice".to_owned(),
        mark: None,
    };
    let sent =
        [(json!({ "comments": { "to": "s-quiet-heron", "comments": [on_cause, on_step] } }), Letter::Comments { to: heron, comments: vec![cause, step] })];
    for (written, letter) in sent {
        assert_eq!(serde_json::to_value(&letter).unwrap(), written);
        assert_eq!(serde_json::from_value::<Letter>(written).unwrap(), letter);
    }
}

#[test]
fn a_letter_names_only_its_recipient_and_its_comments_goes_only_to_a_session_and_never_carries_answers() {
    let (on_cause, _) = comment_on_cause();
    let answers = json!({ "to": { "session": "s-quiet-heron" }, "answers": [{ "ask": "a-1", "values": ["Ship it"] }] });
    let comments = json!({ "to": "s-quiet-heron", "comments": [on_cause] });
    for said in [
        json!({ "comments": strayed(&comments, |c| c["comments"][0]["id"] = json!(3)) }),
        json!({ "comments": strayed(&comments, |c| c["comments"][0]["to"] = json!("s-quiet-heron")) }),
        json!({ "comments": strayed(&comments, |c| c["board"] = json!("report")) }),
        json!({ "comments": strayed(&comments, |c| c["to"] = json!({ "tendy": "lander" })) }),
        json!({ "answers": answers.clone() }),
        json!({ "answers": answers, "comments": comments }),
    ] {
        assert!(serde_json::from_value::<Letter>(said.clone()).is_err(), "{said} decoded");
    }
}

#[test]
fn an_id_outside_the_grammar_is_refused_where_it_is_built_and_where_it_is_read() {
    for bad in ["", "-leading", "two words", "émoji", &"x".repeat(129)] {
        assert!(SessionId::parse(bad).is_err(), "{bad:?} parsed");
        assert!(serde_json::from_value::<SessionId>(json!(bad)).is_err(), "{bad:?} decoded");
    }
    for good in ["quiet-heron", "conv:01J9.x_2", &"x".repeat(128)] {
        assert_eq!(SessionId::parse(good).unwrap().as_str(), good);
    }
}

const HERON: SessionId = SessionId::from_static("quiet-heron");

#[test]
fn an_id_spelled_in_the_source_is_a_constant_equal_to_the_one_its_text_parses_to() {
    let parsed = SessionId::parse("quiet-heron").unwrap();

    assert_eq!(HERON, parsed);
    assert!(std::collections::HashSet::from([parsed]).contains(&HERON));
    assert_eq!(serde_json::to_value(&HERON).unwrap(), json!("quiet-heron"));
    assert_eq!(String::from(HERON), "quiet-heron");
}

#[test]
fn an_id_spelled_in_the_source_outside_the_grammar_is_refused_where_it_is_built() {
    for bad in ["", "-leading", "two words", "émoji", "x".repeat(129).leak()] {
        assert!(std::panic::catch_unwind(|| SessionId::from_static(bad)).is_err(), "{bad:?} was built");
    }
}

const SONNET: ModelId = ModelId::from_static("anthropic/claude-sonnet");

#[test]
fn a_model_id_joins_ids_by_a_slash_as_pi_and_opencode_name_models_and_no_other_id_takes_one() {
    for good in ["anthropic/claude-sonnet", "openrouter/anthropic/claude-3.5-sonnet", "claude-sonnet-4-5", &"x".repeat(128)] {
        assert_eq!(ModelId::parse(good).unwrap().as_str(), good);
        assert_eq!(serde_json::from_value::<ModelId>(json!(good)).unwrap().as_str(), good);
    }
    let long = format!("{}/{}", "x".repeat(64), "x".repeat(64));
    for bad in ["", "/claude", "anthropic/", "anthropic//claude", "anthropic/-claude", "anthropic/two words", &long] {
        assert!(ModelId::parse(bad).is_err(), "{bad:?} parsed");
        assert!(serde_json::from_value::<ModelId>(json!(bad)).is_err(), "{bad:?} decoded");
    }
    assert_eq!(SONNET, ModelId::parse("anthropic/claude-sonnet").unwrap());
    assert!(ModelId::parse("anthropic/").unwrap_err().to_string().contains("'/'"), "the refusal does not name the slash it takes");
    assert!(SessionId::parse("anthropic/claude-sonnet").is_err(), "a session id took a slash");
    assert!(std::panic::catch_unwind(|| ModelId::from_static("anthropic/")).is_err(), "a model id ending in a slash was built");
}

#[test]
fn a_setting_id_has_room_for_fence_before_the_longest_scarf_id_and_none_past_it() {
    let fence = format!("fence.{}", ScarfId::parse("x".repeat(128)).unwrap());
    let over = "x".repeat(fence.len() + 1);

    assert_eq!(SettingId::parse(fence.as_str()).unwrap().as_str(), fence);
    assert_eq!(serde_json::from_value::<SettingId>(json!(fence)).unwrap().as_str(), fence);
    assert!(SettingId::parse(over.as_str()).is_err(), "a setting id took {} characters", over.len());
    assert!(serde_json::from_value::<SettingId>(json!(over)).is_err(), "a setting id decoded with {} characters", over.len());
    assert!(std::panic::catch_unwind(|| SettingId::from_static(over.clone().leak())).is_err(), "a setting id was built with {} characters", over.len());
    assert!(ScarfId::parse("x".repeat(129)).is_err(), "a scarf id took a setting id's room");
}

#[test]
fn a_skill_name_is_one_lowercase_path_segment_so_a_launch_writes_each_skill_only_inside_its_own_folder() {
    for good in ["tend-contract", "daily_notes.v2", "0day", &"x".repeat(128)] {
        assert_eq!(SkillName::parse(good).unwrap().as_str(), good);
        assert_eq!(serde_json::from_value::<SkillName>(json!(good)).unwrap().as_str(), good);
    }
    for bad in ["", ".", "..", ".hidden", "-x", "_x", "/etc", "a/b", "a\\b", "Review", "a:b", "two words", "émoji", &"x".repeat(129)] {
        assert!(SkillName::parse(bad).is_err(), "{bad:?} parsed");
        assert!(serde_json::from_value::<SkillName>(json!(bad)).is_err(), "{bad:?} decoded");
    }
    assert!(SkillName::parse("Review").unwrap_err().to_string().contains("lowercase"), "the refusal does not say a skill's name is lowercase");
    assert!(std::panic::catch_unwind(|| SkillName::from_static("..")).is_err(), "a skill named `..` was built");
}

#[test]
fn a_question_may_carry_one_lean_but_never_two() {
    let option = |label: &str, lean: bool| json!({ "label": label, "consequence": "c", "lean": lean });
    let question = |options: Vec<Value>| json!({ "question": "which?", "options": options });
    assert!(serde_json::from_value::<tend_wire::next::Question>(question(vec![option("a", true), option("b", false)])).is_ok());
    assert!(serde_json::from_value::<tend_wire::next::Question>(question(vec![option("a", true), option("b", true)])).is_err());
}

#[test]
fn an_option_written_without_its_whole_text_reads_as_unclipped_and_a_whole_text_holds_only_a_label_and_a_consequence() {
    let written: AskOption = serde_json::from_value(json!({ "label": "Retry it", "consequence": "the checks run once more", "lean": true })).unwrap();
    let clipped = |whole: Value| json!({ "label": "Retry it…", "consequence": "the checks…", "lean": true, "whole": whole });

    assert_eq!(written.whole, None, "an asker writes an option without its whole text");
    assert!(serde_json::from_value::<AskOption>(clipped(json!({ "label": "Retry it", "consequence": "the checks run once more" }))).is_ok());
    assert!(
        serde_json::from_value::<AskOption>(clipped(json!({ "label": "Retry it", "consequence": "the checks run once more", "lean": true }))).is_err(),
        "a whole text with a lean of its own decoded"
    );
}
