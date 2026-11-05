//! K3's edge tests on D13 `settings`, written from the cards before reading the code: what A20
//! `settings-agents` (Home's Settings sections, optimistic writes with rollback) needs from the one
//! settings write path, the typed values it shows, secrets that never print, and one fence per scarf.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::Path;
use std::sync::Arc;

use serde_json::{Value, json};
use tend_sdk::wire::Setting;
use tend_sdk::{Answer, Control, GardenId, RefusalKind, Scarf, ScarfId, SecretDecl, SettingDecl, SettingId, TemplateId, Toolset, ToolsetId};
use tend_settings::{Scope, Settings};
use tend_state::Writer;
use tend_world::World;

const DIR: &str = "/tend/state";
const MODE: SettingId = SettingId::from_static("agents.mode");
const NEAR_MODE: &str = "agents.mod";
const AUTO_ON: SettingId = SettingId::from_static("agents.auto");
const COLUMNS: SettingId = SettingId::from_static("plan.columns");
const TOKEN: SettingId = SettingId::from_static("calendar.token");
const CALENDAR: ToolsetId = ToolsetId::from_static("calendar");
const CODER: ScarfId = ScarfId::from_static("coder");
const HOME_GARDEN: GardenId = GardenId::from_static("g-one");
const OTHER_GARDEN: GardenId = GardenId::from_static("g-two");

fn toolsets() -> Vec<Toolset> {
    vec![
        Toolset {
            id: ToolsetId::from_static("agents"),
            tools: vec![],
            settings: vec![
                SettingDecl {
                    id: MODE,
                    label: "Mode".into(),
                    default: json!("careful"),
                    control: Control::Select { options: vec!["careful".into(), "fast".into()] },
                },
                SettingDecl { id: AUTO_ON, label: "Auto".into(), default: json!(false), control: Control::Toggle },
            ],
            secrets: vec![],
        },
        Toolset {
            id: ToolsetId::from_static("plan"),
            tools: vec![],
            settings: vec![SettingDecl { id: COLUMNS, label: "Columns".into(), default: json!({ "build": { "auto": false } }), control: Control::Json }],
            secrets: vec![],
        },
        Toolset { id: CALENDAR, tools: vec![], settings: vec![], secrets: vec![SecretDecl { id: TOKEN, label: "Calendar token".into() }] },
    ]
}

fn scarf() -> Scarf {
    Scarf {
        id: CODER,
        code_only: false,
        tools: vec![],
        rules: vec![],
        skills: vec![],
        settings: vec![],
        secrets: vec![],
        template: TemplateId::from_static("garden"),
        helpers: Vec::new(),
    }
}

async fn writer(world: &World) -> Arc<Writer> {
    Arc::new(Writer::open(Path::new(DIR), world).await.unwrap().0)
}

async fn settings_on(world: &World) -> Settings {
    Settings::new(writer(world).await, &toolsets(), &[scarf()]).expect("the fixture declares valid settings")
}

async fn settings() -> Settings {
    settings_on(&World::fake().world).await
}

fn chosen(s: &Settings, garden: &GardenId, id: &SettingId) -> Option<Value> {
    s.value(garden, id).expect("declared").chosen
}

fn refusal(answer: Answer) -> (RefusalKind, String) {
    match answer {
        Answer::Refused(r) => (r.kind, r.why),
        other => panic!("expected a refusal, got {other:?}"),
    }
}

fn is_done(answer: &Answer) -> bool {
    matches!(answer, Answer::Done(_))
}

#[tokio::test]
async fn a_home_write_is_done_and_every_garden_without_its_own_choice_reads_it() {
    let s = settings().await;

    assert!(is_done(&s.write(Scope::Home, &MODE, &[], json!("fast")).await));

    assert_eq!(chosen(&s, &HOME_GARDEN, &MODE), Some(json!("fast")));
    assert_eq!(chosen(&s, &OTHER_GARDEN, &MODE), Some(json!("fast")));
    assert_eq!(s.value(&HOME_GARDEN, &MODE).unwrap().default, json!("careful"));
}

#[tokio::test]
async fn a_gardens_own_choice_wins_there_and_home_stays_for_the_others() {
    let s = settings().await;
    assert!(is_done(&s.write(Scope::Home, &MODE, &[], json!("fast")).await));

    assert!(is_done(&s.write(Scope::Garden(HOME_GARDEN), &MODE, &[], json!("careful")).await));

    assert_eq!(chosen(&s, &HOME_GARDEN, &MODE), Some(json!("careful")));
    assert_eq!(chosen(&s, &OTHER_GARDEN, &MODE), Some(json!("fast")));
}

#[tokio::test]
async fn a_value_its_field_cannot_write_is_refused_invalid_and_the_choice_stays_as_it_was() {
    let s = settings().await;
    assert!(is_done(&s.write(Scope::Home, &MODE, &[], json!("fast")).await));

    let (kind, _) = refusal(s.write(Scope::Home, &MODE, &[], json!("reckless")).await);
    assert_eq!(kind, RefusalKind::Invalid);
    let (kind, _) = refusal(s.write(Scope::Home, &AUTO_ON, &[], json!("yes")).await);
    assert_eq!(kind, RefusalKind::Invalid);

    assert_eq!(chosen(&s, &HOME_GARDEN, &MODE), Some(json!("fast")));
    assert_eq!(chosen(&s, &HOME_GARDEN, &AUTO_ON), None);
}

#[tokio::test]
async fn null_on_the_whole_setting_clears_the_choice_back_to_the_default() {
    let s = settings().await;
    assert!(is_done(&s.write(Scope::Home, &AUTO_ON, &[], json!(true)).await));

    assert!(is_done(&s.write(Scope::Home, &AUTO_ON, &[], Value::Null).await));

    let v = s.value(&HOME_GARDEN, &AUTO_ON).unwrap();
    assert_eq!(v.chosen, None);
    assert_eq!(v.default, json!(false));
}

#[tokio::test]
async fn writing_the_value_already_chosen_is_done_again() {
    let s = settings().await;
    assert!(is_done(&s.write(Scope::Home, &MODE, &[], json!("fast")).await));

    assert!(is_done(&s.write(Scope::Home, &MODE, &[], json!("fast")).await));
    assert_eq!(chosen(&s, &HOME_GARDEN, &MODE), Some(json!("fast")));
}

#[tokio::test]
async fn an_undeclared_id_is_refused_unknown_offering_the_closest_declared_ids() {
    let s = settings().await;
    let typo = SettingId::parse(NEAR_MODE).unwrap();

    let answer = s.write(Scope::Home, &typo, &[], json!("fast")).await;

    match answer {
        Answer::Refused(r) => match r.kind {
            RefusalKind::Unknown { closest } => assert!(closest.contains(&MODE.to_string()), "closest {closest:?}"),
            other => panic!("expected Unknown, got {other:?}"),
        },
        other => panic!("expected a refusal, got {other:?}"),
    }
    assert!(s.value(&HOME_GARDEN, &typo).is_none());
}

#[tokio::test]
async fn a_field_on_one_place_inside_a_json_setting_writes_that_place_and_keeps_the_rest() {
    let s = settings().await;
    let auto = ["build".to_string(), "auto".to_string()];

    assert!(is_done(&s.write(Scope::Home, &COLUMNS, &auto, json!(true)).await));

    assert_eq!(chosen(&s, &HOME_GARDEN, &COLUMNS), Some(json!({ "build": { "auto": true } })));
}

#[tokio::test]
async fn a_place_the_setting_does_not_hold_is_refused_invalid_and_never_made() {
    let s = settings().await;
    let missing = ["ship".to_string(), "auto".to_string()];

    let (kind, _) = refusal(s.write(Scope::Home, &COLUMNS, &missing, json!(true)).await);

    assert_eq!(kind, RefusalKind::Invalid);
    assert_eq!(chosen(&s, &HOME_GARDEN, &COLUMNS), None);
}

#[tokio::test]
async fn a_secret_given_in_home_is_read_back_never_printed_and_no_longer_a_sign_in_needed() {
    let s = settings().await;
    assert!(s.signins_needed().contains(&TOKEN));
    assert!(s.secret(&CALENDAR, &TOKEN).is_none());

    assert!(is_done(&s.write(Scope::Home, &TOKEN, &[], json!("sk-very-secret")).await));

    let secret = s.secret(&CALENDAR, &TOKEN).expect("given");
    assert_eq!(secret.expose(), "sk-very-secret");
    assert!(!format!("{secret:?}").contains("sk-very-secret"));
    assert!(!s.signins_needed().contains(&TOKEN));
}

#[tokio::test]
async fn clearing_a_secret_makes_it_a_sign_in_needed_again() {
    let s = settings().await;
    assert!(is_done(&s.write(Scope::Home, &TOKEN, &[], json!("sk-very-secret")).await));

    assert!(is_done(&s.write(Scope::Home, &TOKEN, &[], Value::Null).await));

    assert!(s.secret(&CALENDAR, &TOKEN).is_none());
    assert!(s.signins_needed().contains(&TOKEN));
}

#[tokio::test]
async fn a_secret_written_at_a_garden_is_refused_invalid_and_never_kept() {
    let s = settings().await;

    let (kind, why) = refusal(s.write(Scope::Garden(HOME_GARDEN), &TOKEN, &[], json!("sk-garden-secret")).await);

    assert_eq!(kind, RefusalKind::Invalid);
    assert!(!why.contains("sk-garden-secret"), "the refusal repeats the secret: {why}");
    assert!(s.secret(&CALENDAR, &TOKEN).is_none());
}

#[tokio::test]
async fn a_refused_secret_write_never_repeats_the_value_it_was_sent() {
    let s = settings().await;

    let (kind, why) = refusal(s.write(Scope::Home, &TOKEN, &[], json!(271_828_182)).await);
    assert_eq!(kind, RefusalKind::Invalid);
    assert!(!why.contains("271828182"), "the refusal repeats the value: {why}");

    let nowhere = ["inner".to_string()];
    let (kind, why) = refusal(s.write(Scope::Home, &TOKEN, &nowhere, json!("sk-leaked")).await);
    assert_eq!(kind, RefusalKind::Invalid);
    assert!(!why.contains("sk-leaked"), "the refusal repeats the value: {why}");
}

#[tokio::test]
async fn each_scarf_has_one_fence_set_in_home_through_the_one_write_and_refused_at_a_garden() {
    let s = settings().await;
    let fence = Settings::fence_of(&CODER).expect("a fence id");
    let fresh = s.value(&HOME_GARDEN, &fence).expect("the fence is declared");
    assert_eq!(fresh.chosen, None);
    assert_eq!(fresh.default, Value::Null);

    let wanted = json!({ "allow": ["calendar"] });
    assert!(is_done(&s.write(Scope::Home, &fence, &[], wanted.clone()).await));
    assert_eq!(chosen(&s, &OTHER_GARDEN, &fence), Some(wanted.clone()));

    let (kind, _) = refusal(s.write(Scope::Garden(HOME_GARDEN), &fence, &[], json!({})).await);
    assert_eq!(kind, RefusalKind::Invalid);
    assert_eq!(chosen(&s, &HOME_GARDEN, &fence), Some(wanted));
}

#[tokio::test]
async fn a_choice_is_still_there_after_the_daemon_opens_its_state_again() {
    let fake = World::fake();
    {
        let s = settings_on(&fake.world).await;
        assert!(is_done(&s.write(Scope::Home, &MODE, &[], json!("fast")).await));
        assert!(is_done(&s.write(Scope::Home, &TOKEN, &[], json!("sk-kept")).await));
    }

    let s = settings_on(&fake.world).await;

    assert_eq!(chosen(&s, &HOME_GARDEN, &MODE), Some(json!("fast")));
    assert_eq!(s.secret(&CALENDAR, &TOKEN).map(|t| t.expose().to_string()), Some("sk-kept".into()));
}

#[tokio::test]
async fn every_scarf_the_grammar_lets_be_named_has_a_fence_settings_can_edit() {
    let long = ScarfId::parse("c".repeat(125)).unwrap();
    let long_scarf = Scarf { id: long.clone(), ..scarf() };
    let s = Settings::new(writer(&World::fake().world).await, &toolsets(), &[long_scarf]).expect("a long scarf declares valid settings");

    let fence = Settings::fence_of(&long).expect("every scarf has one fence (F9)");

    assert!(s.value(&HOME_GARDEN, &fence).is_some());
    assert!(is_done(&s.write(Scope::Home, &fence, &[], json!({ "allow": [] })).await));
}

fn entry(list: &[Setting], id: &SettingId) -> Setting {
    list.iter().find(|e| &e.id == id).cloned().unwrap_or_else(|| panic!("{id} is not listed"))
}

fn ids(list: &[Setting]) -> Vec<String> {
    list.iter().map(|e| e.id.to_string()).collect()
}

#[tokio::test]
async fn the_list_at_home_holds_every_declared_setting_secret_and_fence_with_its_label_control_and_no_path() {
    let s = settings().await;
    let fence = Settings::fence_of(&CODER).unwrap();

    let list = s.list(&Scope::Home);

    let mut got = ids(&list);
    got.sort();
    let mut want = vec![MODE.to_string(), AUTO_ON.to_string(), COLUMNS.to_string(), TOKEN.to_string(), fence.to_string()];
    want.sort();
    assert_eq!(got, want);
    let mode = entry(&list, &MODE);
    assert_eq!(mode.label, "Mode");
    assert_eq!(mode.control, Control::Select { options: vec!["careful".into(), "fast".into()] });
    assert_eq!(mode.value, json!("careful"));
    assert!(list.iter().all(|e| e.path.is_empty()));
    assert_eq!(entry(&list, &TOKEN).label, "Calendar token");
    assert_eq!(entry(&list, &TOKEN).control, Control::Secret);
    assert_eq!(entry(&list, &fence).control, Control::Json);
    assert!(!entry(&list, &fence).label.is_empty());
}

#[tokio::test]
async fn the_list_at_a_scope_shows_the_value_seen_there_chosen_else_homes_else_the_default() {
    let s = settings().await;
    assert!(is_done(&s.write(Scope::Home, &MODE, &[], json!("fast")).await));
    assert!(is_done(&s.write(Scope::Garden(HOME_GARDEN), &AUTO_ON, &[], json!(true)).await));

    let here = s.list(&Scope::Garden(HOME_GARDEN));
    let there = s.list(&Scope::Garden(OTHER_GARDEN));
    let home = s.list(&Scope::Home);

    assert_eq!(entry(&here, &MODE).value, json!("fast"));
    assert_eq!(entry(&here, &AUTO_ON).value, json!(true));
    assert_eq!(entry(&there, &MODE).value, json!("fast"));
    assert_eq!(entry(&there, &AUTO_ON).value, json!(false));
    assert_eq!(entry(&home, &AUTO_ON).value, json!(false));
}

#[tokio::test]
async fn a_given_secret_is_listed_with_a_null_value_and_its_text_reaches_no_entry_at_any_scope() {
    let s = settings().await;
    assert!(is_done(&s.write(Scope::Home, &TOKEN, &[], json!("sk-listed-never")).await));

    for at in [Scope::Home, Scope::Garden(HOME_GARDEN)] {
        let list = s.list(&at);
        assert_eq!(entry(&list, &TOKEN).value, Value::Null);
        assert!(!format!("{list:?}").contains("sk-listed-never"));
    }
    assert!(!s.signins_needed().contains(&TOKEN));
}

#[tokio::test]
async fn after_a_refused_write_the_list_shows_the_value_shown_before_so_a20_rolls_back_to_it() {
    let s = settings().await;
    assert!(is_done(&s.write(Scope::Home, &MODE, &[], json!("fast")).await));
    let before = s.list(&Scope::Home);
    let fence = Settings::fence_of(&CODER).unwrap();

    let (kind, _) = refusal(s.write(Scope::Home, &MODE, &[], json!("reckless")).await);
    let (fence_kind, _) = refusal(s.write(Scope::Garden(HOME_GARDEN), &fence, &[], json!({})).await);

    assert_eq!(kind, RefusalKind::Invalid);
    assert_eq!(fence_kind, RefusalKind::Invalid);
    assert_eq!(s.list(&Scope::Home), before);
}

#[tokio::test]
async fn a_listed_entry_writes_back_through_the_one_write_by_the_id_and_path_it_was_listed_with() {
    let s = settings().await;
    let columns = entry(&s.list(&Scope::Home), &COLUMNS);

    let mut edited = columns.value.clone();
    edited["build"]["auto"] = json!(true);
    assert!(is_done(&s.write(Scope::Home, &columns.id, &columns.path, edited.clone()).await));

    assert_eq!(entry(&s.list(&Scope::Home), &COLUMNS).value, edited);
}

#[tokio::test]
async fn a_scarfs_fence_is_listed_at_every_garden_with_homes_choice_since_it_is_chosen_once() {
    let s = settings().await;
    let fence = Settings::fence_of(&CODER).unwrap();
    let wanted = json!({ "allow": ["calendar"] });
    assert!(is_done(&s.write(Scope::Home, &fence, &[], wanted.clone()).await));

    for at in [Scope::Home, Scope::Garden(HOME_GARDEN), Scope::Garden(OTHER_GARDEN)] {
        assert_eq!(entry(&s.list(&at), &fence).value, wanted);
    }
}

#[tokio::test]
async fn the_list_keeps_its_order_across_writes_so_a_section_does_not_reshuffle() {
    let s = settings().await;
    let before = ids(&s.list(&Scope::Home));

    assert!(is_done(&s.write(Scope::Home, &MODE, &[], json!("fast")).await));
    assert!(is_done(&s.write(Scope::Home, &TOKEN, &[], json!("sk-order")).await));

    assert_eq!(ids(&s.list(&Scope::Home)), before);
}

#[tokio::test]
async fn a_secret_reaches_no_read_but_secret_by_the_toolset_that_declared_it() {
    let s = settings().await;
    assert!(is_done(&s.write(Scope::Home, &TOKEN, &[], json!("sk-owned")).await));

    assert!(s.value(&HOME_GARDEN, &TOKEN).is_none());
    let refused = s.read::<Option<String>>(&HOME_GARDEN, &TOKEN).expect_err("a secret is not read by read()");
    assert_eq!(refused.kind, RefusalKind::Invalid);
    assert!(!refused.why.contains("sk-owned"));
    assert!(s.secret(&ToolsetId::from_static("agents"), &TOKEN).is_none());
    assert_eq!(s.secret(&CALENDAR, &TOKEN).map(|t| t.expose().to_string()), Some("sk-owned".into()));
}

#[tokio::test]
async fn a_declaration_that_would_take_over_a_scarfs_fence_is_refused_at_load_and_named() {
    let squatter = Toolset {
        id: ToolsetId::from_static("fence"),
        tools: vec![],
        settings: vec![SettingDecl { id: SettingId::from_static("fence.coder"), label: "Not yours".into(), default: json!({}), control: Control::Json }],
        secrets: vec![],
    };
    let mut all = toolsets();
    all.push(squatter);

    let refused = Settings::new(writer(&World::fake().world).await, &all, &[scarf()]).err().expect("a fence id declared by a toolset is refused");

    assert_eq!(refused.kind, RefusalKind::Invalid);
    assert!(refused.why.contains("fence.coder"), "the refusal names the id: {}", refused.why);
}

#[tokio::test]
async fn a_scarfs_own_setting_is_listed_with_its_label_and_written_through_the_one_write() {
    let depth = SettingId::from_static("coder.depth");
    let own = Scarf { settings: vec![SettingDecl { id: depth.clone(), label: "Depth".into(), default: json!("2"), control: Control::Text }], ..scarf() };
    let s = Settings::new(writer(&World::fake().world).await, &toolsets(), &[own]).expect("a scarf declares inside its namespace");

    assert_eq!(entry(&s.list(&Scope::Home), &depth).label, "Depth");
    assert_eq!(entry(&s.list(&Scope::Home), &depth).value, json!("2"));
    assert!(is_done(&s.write(Scope::Home, &depth, &[], json!("3")).await));
    assert_eq!(entry(&s.list(&Scope::Home), &depth).value, json!("3"));
}
