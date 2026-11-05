//! Settings as the runtime, Settings' write procedure and a tool's sign-in read them: declared
//! settings and secrets with Home's choices and a garden's own, written through one procedure, kept
//! in the state document.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fmt::Debug;
use std::path::Path;
use std::str::FromStr;
use std::sync::Arc;

use serde_json::{Value, json};
use tend_sdk::testing::fixture;
use tend_sdk::wire::Setting;
use tend_sdk::{Answer, Control, Refusal, RefusalKind, Scarf, SecretDecl, SettingDecl, SettingId, SettingValue, Toolset, ToolsetId};
use tend_settings::{Declarations, Scope, Settings};
use tend_state::Writer;
use tend_world::{FakeWorld, World};

const DIR: &str = "/data/dev.tend/state";

fn id<T: FromStr<Err = E>, E: Debug>(text: &str) -> T {
    text.parse().unwrap()
}

fn decl(name: &str, default: Value, control: Control) -> SettingDecl {
    SettingDecl { id: id(name), label: name.to_owned(), default, control }
}

/// The hours tool's settings and its sign-in, and two scarves: one with a ruling of its own.
fn declared() -> (Vec<Toolset>, Vec<Scarf>) {
    let mut hours = fixture::toolset(Vec::new());
    hours.id = id("hours");
    hours.settings.push(decl("hours.zone", json!("UTC"), Control::Text));
    hours.settings.push(decl("hours.columns", json!({ "late": false, "early": true }), Control::Json));
    hours.secrets.push(SecretDecl { id: id("hours.token"), label: "Calendar token".to_owned() });
    let mut lander = fixture::scarf("lander", &[], Vec::new());
    lander.settings.push(decl("lander.squash", json!(true), Control::Toggle));
    lander.settings.push(decl("lander.reviewer", json!("bot"), Control::Select { options: vec!["bot".to_owned(), "person".to_owned()] }));
    (vec![hours], vec![lander, fixture::scarf("scout", &[], Vec::new())])
}

async fn open(world: &World) -> Settings {
    let (writer, _doc) = Writer::open(Path::new(DIR), world).await.unwrap();
    let (toolsets, scarves) = declared();
    Settings::new(Arc::new(writer), &toolsets, &scarves).expect("the fixture declares valid settings")
}

fn home() -> Scope {
    Scope::Home
}

fn garden(name: &str) -> Scope {
    Scope::Garden(id(name))
}

fn path(places: &[&str]) -> Vec<String> {
    places.iter().map(|place| (*place).to_owned()).collect()
}

fn refusal(answer: Answer) -> (RefusalKind, String) {
    match answer {
        Answer::Refused(refusal) => (refusal.kind, refusal.why),
        other => panic!("expected a refusal, got {other:?}"),
    }
}

fn hours() -> ToolsetId {
    id("hours")
}

fn toolset(name: &str, settings: &[&str]) -> Toolset {
    let mut set = fixture::toolset(Vec::new());
    set.id = id(name);
    set.settings = settings.iter().map(|setting| decl(setting, json!("UTC"), Control::Text)).collect();
    set
}

fn done(answer: Answer) {
    assert!(matches!(answer, Answer::Done(_)), "expected done, got {answer:?}");
}

#[tokio::test]
async fn a_garden_reads_its_own_choice_then_homes_then_the_declared_default() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    let zone: SettingId = id("hours.zone");

    assert_eq!(settings.value(&id("billing"), &zone), Some(SettingValue { chosen: None, default: json!("UTC") }));
    assert_eq!(settings.read::<String>(&id("billing"), &zone), Ok("UTC".to_owned()));

    done(settings.write(home(), &zone, &[], json!("Europe/Zurich")).await);
    done(settings.write(garden("billing"), &zone, &[], json!("America/New_York")).await);

    assert_eq!(settings.read::<String>(&id("billing"), &zone), Ok("America/New_York".to_owned()));
    assert_eq!(settings.read::<String>(&id("billing-2"), &zone), Ok("Europe/Zurich".to_owned()), "another garden reads Home's choice");
    assert_eq!(settings.value(&id("billing"), &zone).unwrap().default, json!("UTC"));
}

// traces: D13 keep "A garden reads its settings looking upward"
#[tokio::test]
async fn a_garden_reads_the_nearest_choice_above_it_and_one_it_chooses_alone_only_where_its_garden_chose() {
    let fake = FakeWorld::new();
    let (writer, _doc) = Writer::open(Path::new(DIR), &fake.world).await.unwrap();
    let (toolsets, scarves) = declared();
    let squash: SettingId = id("lander.squash");
    let declared = Declarations::of(&toolsets, &scarves).unwrap().garden_alone(std::slice::from_ref(&squash));
    let settings = Settings::on(Arc::new(writer), declared);
    settings.look_upward(Arc::new(|garden: &tend_sdk::GardenId| match garden.as_str() {
        "s-coder" | "billing" => vec![id("billing"), id("home")],
        "refunds" => vec![id("refunds"), id("billing"), id("home")],
        _ => vec![garden.clone(), id("home")],
    }));
    let zone: SettingId = id("hours.zone");
    done(settings.write(home(), &zone, &[], json!("Europe/Zurich")).await);
    done(settings.write(garden("billing"), &zone, &[], json!("America/New_York")).await);
    done(settings.write(garden("billing"), &squash, &[], json!(false)).await);

    assert_eq!(settings.read::<String>(&id("refunds"), &zone), Ok("America/New_York".to_owned()), "billing is nearer than Home");
    assert_eq!(settings.read::<String>(&id("s-coder"), &zone), Ok("America/New_York".to_owned()), "an agent's garden reads its planter's");
    assert_eq!(settings.read::<String>(&id("payroll"), &zone), Ok("Europe/Zurich".to_owned()));
    assert_eq!(settings.read::<bool>(&id("s-coder"), &squash), Ok(false), "an agent's garden chooses nothing alone, so it reads its planter's");
    assert_eq!(settings.read::<bool>(&id("refunds"), &squash), Ok(true), "a garden alone never reads the one above");
}

// traces: D13 keep "A garden reads its settings looking upward"
#[tokio::test]
async fn a_garden_whose_way_up_is_unknown_reads_a_setting_chosen_alone_as_its_default_never_homes() {
    let fake = FakeWorld::new();
    let (writer, _doc) = Writer::open(Path::new(DIR), &fake.world).await.unwrap();
    let (toolsets, scarves) = declared();
    let squash: SettingId = id("lander.squash");
    let declared = Declarations::of(&toolsets, &scarves).unwrap().garden_alone(std::slice::from_ref(&squash));
    let settings = Settings::on(Arc::new(writer), declared);
    settings.look_upward(Arc::new(|garden: &tend_sdk::GardenId| match garden.as_str() {
        "s-gone" => Vec::new(),
        _ => vec![garden.clone(), id("home")],
    }));
    done(settings.write(home(), &squash, &[], json!(false)).await);

    assert_eq!(settings.read::<bool>(&id("s-gone"), &squash), Ok(true), "an unknown session's garden reads the default, not Home's choice");
    assert_eq!(settings.read::<bool>(&id("home"), &squash), Ok(false), "Home reads its own choice");
    let listed = settings.list(&home()).into_iter().find(|setting| setting.id == squash).unwrap();
    assert_eq!(listed.value, json!(false), "Home's list shows its own choice");
}

#[tokio::test]
async fn null_on_the_whole_setting_clears_the_choice_so_the_one_below_shows_again() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    let zone: SettingId = id("hours.zone");
    done(settings.write(home(), &zone, &[], json!("Europe/Zurich")).await);
    done(settings.write(garden("billing"), &zone, &[], json!("Asia/Tokyo")).await);

    done(settings.write(garden("billing"), &zone, &[], Value::Null).await);
    assert_eq!(settings.read::<String>(&id("billing"), &zone), Ok("Europe/Zurich".to_owned()));

    done(settings.write(home(), &zone, &[], Value::Null).await);
    assert_eq!(settings.value(&id("billing"), &zone), Some(SettingValue { chosen: None, default: json!("UTC") }));
}

#[tokio::test]
async fn a_field_writes_the_place_its_path_names_and_keeps_the_rest_of_the_setting() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    let columns: SettingId = id("hours.columns");

    done(settings.write(garden("billing"), &columns, &path(&["late"]), json!(true)).await);

    assert_eq!(settings.read::<Value>(&id("billing"), &columns), Ok(json!({ "late": true, "early": true })));
    assert_eq!(settings.read::<Value>(&id("ops"), &columns), Ok(json!({ "late": false, "early": true })), "Home still reads the default");
}

#[tokio::test]
async fn a_place_the_setting_does_not_hold_is_refused_invalid_and_nothing_is_written() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    let columns: SettingId = id("hours.columns");

    let (kind, why) = refusal(settings.write(home(), &columns, &path(&["weekend"]), json!(true)).await);

    assert_eq!(kind, RefusalKind::Invalid);
    assert!(why.contains("hours.columns") && why.contains("weekend"), "{why}");
    assert_eq!(settings.value(&id("ops"), &columns).unwrap().chosen, None);
}

#[tokio::test]
async fn a_value_the_settings_field_cannot_write_is_refused_invalid() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;

    let (toggle, _) = refusal(settings.write(home(), &id("lander.squash"), &[], json!("yes")).await);
    let (select, why) = refusal(settings.write(garden("billing"), &id("lander.reviewer"), &[], json!("anyone")).await);
    let (text, _) = refusal(settings.write(home(), &id("hours.zone"), &[], json!(7)).await);

    assert_eq!([toggle, select, text], [RefusalKind::Invalid, RefusalKind::Invalid, RefusalKind::Invalid]);
    assert!(why.contains("lander.reviewer"), "{why}");
    assert_eq!(settings.read::<String>(&id("billing"), &id("lander.reviewer")), Ok("bot".to_owned()));
}

// traces: D13 not "KI-18: rulings hard-coded instead of declared"
#[tokio::test]
async fn a_ruling_is_a_declared_setting_and_one_nobody_declares_is_neither_read_nor_written() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    done(settings.write(garden("billing"), &id("lander.squash"), &[], json!(false)).await);

    assert_eq!(settings.read::<bool>(&id("billing"), &id("lander.squash")), Ok(false), "the scarf reads the person's ruling, not a constant");

    let (kind, why) = refusal(settings.write(home(), &id("lander.squosh"), &[], json!(true)).await);
    assert!(matches!(&kind, RefusalKind::Unknown { closest } if closest.first().map(String::as_str) == Some("lander.squash")), "{kind:?}");
    assert!(why.contains("lander.squosh"), "{why}");
    assert_eq!(settings.value(&id("billing"), &id("lander.squosh")), None);
    assert!(matches!(settings.read::<bool>(&id("billing"), &id("lander.squosh")), Err(Refusal { kind: RefusalKind::Unknown { .. }, .. })));
}

// traces: D13 keep "Fences are settings: one per scarf"
#[tokio::test]
async fn every_scarf_has_one_fence_setting_and_core_ships_no_fence_value() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;

    for scarf in ["lander", "scout"] {
        let fence = Settings::fence_of(&id(scarf)).unwrap();
        assert_eq!(settings.value(&id("billing"), &fence), Some(SettingValue { chosen: None, default: Value::Null }), "{scarf}");
    }
    assert_eq!(settings.value(&id("billing"), &Settings::fence_of(&id("nobody")).unwrap()), None);
}

// traces: D13 keep "set once in Home"
#[tokio::test]
async fn a_fence_is_set_once_in_home_and_no_garden_sets_its_own() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    let fence = Settings::fence_of(&id("lander")).unwrap();
    let only_claude = json!({ "programs": ["claude-code"], "kinds": {}, "denyProviders": [] });

    let (kind, why) = refusal(settings.write(garden("billing"), &fence, &[], only_claude.clone()).await);
    assert_eq!(kind, RefusalKind::Invalid);
    assert!(why.contains("Home"), "{why}");

    done(settings.write(home(), &fence, &[], only_claude.clone()).await);
    assert_eq!(settings.read::<Value>(&id("billing"), &fence), Ok(only_claude.clone()));
    assert_eq!(settings.read::<Value>(&id("ops"), &fence), Ok(only_claude));
}

// traces: D13 keep "edited through the one settings write path (F9)"
#[tokio::test]
async fn a_fence_is_edited_through_the_same_write_as_any_setting_place_by_place() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    let fence = Settings::fence_of(&id("scout")).unwrap();
    done(settings.write(home(), &fence, &[], json!({ "programs": null, "kinds": {}, "denyProviders": [] })).await);

    done(settings.write(home(), &fence, &path(&["denyProviders"]), json!(["openai"])).await);
    let (kind, _) = refusal(settings.write(home(), &fence, &path(&["budget"]), json!(3)).await);

    assert_eq!(settings.read::<Value>(&id("billing"), &fence), Ok(json!({ "programs": null, "kinds": {}, "denyProviders": ["openai"] })));
    assert_eq!(kind, RefusalKind::Invalid);
}

#[tokio::test]
async fn a_secret_is_given_in_home_alone_and_neither_its_answer_nor_its_debug_form_prints_it() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    let token: SettingId = id("hours.token");
    assert_eq!(settings.secret(&hours(), &token).map(|secret| secret.expose().to_owned()), None);

    let (kind, _) = refusal(settings.write(garden("billing"), &token, &[], json!("tok-garden")).await);
    assert_eq!(kind, RefusalKind::Invalid);
    let answer = settings.write(home(), &token, &[], json!("tok-123")).await;

    assert!(!format!("{answer:?}").contains("tok-123"), "the answer never repeats a secret");
    let secret = settings.secret(&hours(), &token).unwrap();
    assert_eq!(secret.expose(), "tok-123");
    assert!(!format!("{secret:?}").contains("tok-123"), "a secret never prints");
    assert_eq!(settings.secret(&hours(), &id("hours.zone")).map(|secret| secret.expose().to_owned()), None, "only a declared secret is a secret");
}

#[tokio::test]
async fn the_list_at_a_scope_holds_every_declared_setting_with_its_label_and_the_value_seen_there_and_no_secrets_value() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    done(settings.write(home(), &id("hours.zone"), &[], json!("Europe/Zurich")).await);
    done(settings.write(garden("billing"), &id("lander.squash"), &[], json!(false)).await);
    done(settings.write(home(), &id("hours.token"), &[], json!("tok-123")).await);

    let at_billing = settings.list(&garden("billing"));
    let at_home = settings.list(&home());

    let entry = |list: &[Setting], name: &str| list.iter().find(|setting| setting.id.as_str() == name).cloned().unwrap();
    assert_eq!(at_billing.len(), 7, "four settings, one secret and a fence for each of two scarves");
    assert_eq!(entry(&at_billing, "hours.zone").value, json!("Europe/Zurich"), "a garden sees Home's choice");
    assert_eq!(entry(&at_billing, "lander.squash").value, json!(false));
    assert_eq!(entry(&at_home, "lander.squash").value, json!(true), "Home sees no garden's choice");
    assert_eq!(entry(&at_home, "hours.columns").value, json!({ "late": false, "early": true }));
    let token = entry(&at_home, "hours.token");
    assert_eq!((token.label.as_str(), token.value, token.control), ("Calendar token", Value::Null, Control::Secret));
    let fence = entry(&at_home, Settings::fence_of(&id("scout")).unwrap().as_str());
    assert!(fence.label.contains("scout") && fence.path.is_empty(), "{fence:?}");
}

#[tokio::test]
async fn a_refused_secret_never_repeats_what_was_sent() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;

    let (kind, why) = refusal(settings.write(home(), &id("hours.token"), &path(&["inner"]), json!("tok-leak")).await);

    assert_eq!(kind, RefusalKind::Invalid);
    assert!(!why.contains("tok-leak"), "{why}");
}

#[tokio::test]
async fn the_sign_ins_still_needed_are_the_declared_secrets_not_given_yet() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    assert_eq!(settings.signins_needed(), vec![id::<SettingId, _>("hours.token")]);

    done(settings.write(home(), &id("hours.token"), &[], json!("tok-123")).await);

    assert!(settings.signins_needed().is_empty());
}

#[tokio::test]
async fn choices_and_secrets_survive_a_restart() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    done(settings.write(garden("billing"), &id("lander.squash"), &[], json!(false)).await);
    done(settings.write(home(), &id("hours.token"), &[], json!("tok-123")).await);
    drop(settings);

    let settings = open(&fake.world).await;

    assert_eq!(settings.read::<bool>(&id("billing"), &id("lander.squash")), Ok(false));
    assert_eq!(settings.secret(&hours(), &id("hours.token")).map(|secret| secret.expose().to_owned()), Some("tok-123".to_owned()));
}

#[tokio::test]
async fn a_choice_that_does_not_read_as_its_type_refuses_only_its_own_read_and_never_repeats_text() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    done(settings.write(home(), &id("hours.zone"), &[], json!("Mars/Olympus")).await);

    let refused = settings.read::<u32>(&id("billing"), &id("hours.zone")).unwrap_err();

    assert_eq!(refused.kind, RefusalKind::Invalid);
    assert!(refused.why.contains("hours.zone") && !refused.why.contains("Olympus"), "{}", refused.why);
    assert_eq!(settings.read::<bool>(&id("billing"), &id("lander.squash")), Ok(true), "the other settings still read");
}

// traces: D14 keep "A setting id names its owner"
#[tokio::test]
async fn a_setting_id_names_its_owner_or_the_load_is_refused() {
    let fake = FakeWorld::new();
    let (writer, _doc) = Writer::open(Path::new(DIR), &fake.world).await.unwrap();
    let writer = Arc::new(writer);
    let refused = |result: Result<Settings, Refusal>, needle: &str| {
        let refusal = result.err().expect("the load is refused");
        assert_eq!(refusal.kind, RefusalKind::Invalid);
        assert!(refusal.why.contains(needle), "{}", refusal.why);
    };

    refused(Settings::new(writer.clone(), &[toolset("hours", &["fence.lander"])], &[]), "fence");
    refused(Settings::new(writer.clone(), &[toolset("fence", &["fence.lander"])], &[]), "fence");
    refused(Settings::new(writer.clone(), &[toolset("hours", &["calendar.zone"])], &[]), "namespace");
    refused(Settings::new(writer.clone(), &[toolset("hours", &["hoursly.zone"])], &[]), "namespace");
    refused(Settings::new(writer.clone(), &[toolset("hours", &["hours.zone"]), toolset("hours", &["hours.zone"])], &[]), "twice");
    let mut twin = fixture::scarf("hours", &[], Vec::new());
    twin.settings.push(decl("hours.zone", json!("GMT"), Control::Text));
    refused(Settings::new(writer.clone(), &[toolset("hours", &["hours.zone"])], &[twin]), "twice");

    let mut lander = fixture::scarf("lander", &[], Vec::new());
    lander.settings.push(decl("scout.squash", json!(true), Control::Toggle));
    refused(Settings::new(writer.clone(), &[], &[lander]), "namespace");

    let mut own = fixture::scarf("lander", &[], Vec::new());
    own.settings.push(decl("lander.squash", json!(true), Control::Toggle));
    assert!(Settings::new(writer, &[toolset("hours", &["hours", "hours.zone"])], &[own]).is_ok(), "each declaring in its own namespace loads");
}

// traces: D14 keep "A secret is read only through secret()"
#[tokio::test]
async fn a_secret_is_read_only_through_secret_by_the_toolset_that_declared_it() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    let token: SettingId = id("hours.token");
    done(settings.write(home(), &token, &[], json!("tok-xyz")).await);

    assert_eq!(settings.value(&id("billing"), &token), None, "value never serves a secret");
    let refused = settings.read::<String>(&id("billing"), &token).unwrap_err();
    assert_eq!(refused.kind, RefusalKind::Invalid);
    assert!(!refused.why.contains("tok-xyz"), "a refusal never repeats the secret: {}", refused.why);
    assert_eq!(settings.secret(&id("plan"), &token), None, "another toolset reads none of it");
    assert_eq!(settings.secret(&hours(), &token).map(|secret| secret.expose().to_owned()), Some("tok-xyz".to_owned()), "secret() is the one path");
}

// traces: D13 keep "A setting Tend reads for all of Home"
#[tokio::test]
async fn a_setting_tend_reads_for_all_of_home_is_chosen_there_alone_and_a_garden_reads_homes() {
    let fake = FakeWorld::new();
    let (writer, _doc) = Writer::open(Path::new(DIR), &fake.world).await.unwrap();
    let (toolsets, scarves) = declared();
    let zone: SettingId = id("hours.zone");
    let settings = Settings::on(Arc::new(writer), Declarations::of(&toolsets, &scarves).unwrap().home_alone(std::slice::from_ref(&zone)));

    let (kind, _) = refusal(settings.write(garden("billing"), &zone, &[], json!("America/New_York")).await);
    done(settings.write(home(), &zone, &[], json!("Europe/Zurich")).await);

    assert_eq!(kind, RefusalKind::Invalid);
    assert_eq!(settings.read::<String>(&id("billing"), &zone), Ok("Europe/Zurich".to_owned()));
    assert!(!settings.own(&id("billing")).iter().any(|listed| listed.setting.id == zone));
}

#[tokio::test]
async fn a_garden_lists_what_it_may_choose_marks_only_its_own_and_an_ended_garden_forgets_them() {
    let fake = FakeWorld::new();
    let settings = open(&fake.world).await;
    let (zone, squash): (SettingId, SettingId) = (id("hours.zone"), id("lander.squash"));
    let shown = |g: &str| {
        settings
            .own(&id(g))
            .into_iter()
            .map(|listed| (listed.setting.id.clone(), (listed.setting.value, listed.chosen)))
            .collect::<std::collections::BTreeMap<_, _>>()
    };

    done(settings.write(home(), &zone, &[], json!("Europe/Zurich")).await);
    done(settings.write(garden("billing"), &squash, &[], json!(false)).await);
    let billing = shown("billing");
    let other = shown("docs");

    assert_eq!(billing[&zone], (json!("Europe/Zurich"), false), "Home's choice is not the garden's own");
    assert_eq!(billing[&squash], (json!(false), true));
    assert_eq!(other[&squash], (json!(true), false));
    assert!(!billing.contains_key(&id::<SettingId, _>("hours.token")), "a secret is Home's alone");

    settings.forget(&id("billing")).await.unwrap();
    assert_eq!(shown("billing")[&squash], (json!(true), false));
    assert_eq!(settings.read::<String>(&id("billing"), &zone), Ok("Europe/Zurich".to_owned()));
}
