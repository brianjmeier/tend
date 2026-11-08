//! Settings › Agents, Models, Accounts, Secrets and Appearance (A20), over a fixture per section.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::rc::Rc;

use common::{El, render, render_in};
use futures::executor::block_on;
use serde_json::{Value, json};
use tend_app::catalog::conversation::composer::Call;
use tend_app::catalog::setting::{Change, Setting, SettingProps, SettingView, SettingWrites, Writing, json as parse_json, write};
use tend_app::catalog::settings::accounts::{AccountWrites, Accounts, AccountsProps, declare, reset_words, sign_in_words, state_words, with_reset};
use tend_app::catalog::settings::agents::{ScarfTable, ScarfTableProps, by_owner, owned_by};
use tend_app::catalog::settings::models::{FenceView, LadderView, Models, ModelsProps, ModelsView, choice_of, reaches, with_choice, with_reach};
use tend_app::catalog::settings::{SettingsSection, SettingsSectionProps};
use tend_view::{BoardPath, Data};
use tend_wire::r#gen::types::{
    AccountRow, AccountsAddInput, AccountsListAnswer, AccountsRemoveInput, AccountsScheduleInput, AccountsSignInBeginInput, AccountsSignInCompleteInput,
    CredentialAvailability, SignInStarted, SignInStatus,
};
use tend_wire::next::{Control, Owners, Setting as SettingEntry, SettingsSection as Section};

fn setting(id: &str, label: &str, value: Value, control: Control) -> SettingEntry {
    SettingEntry { id: id.parse().unwrap(), path: Vec::new(), label: label.to_owned(), value, control }
}

fn chosen(entry: SettingEntry) -> SettingView {
    SettingView { setting: entry, chosen: true }
}

/// A crossing as D6 words it, remedy and all.
const CROSSING: &str =
    "The ladder Daily crosses the fence of the scarf builder: pi is not a program the fence allows. Take the scarf off the ladder or change the rung.";

fn theme() -> SettingEntry {
    setting("appearance.theme", "Theme", json!("system"), Control::Select { options: vec!["system".into(), "light".into(), "dark".into()] })
}

/// The daemon's settings write: answers each write with `answer`, and keeps what it was sent.
struct Daemon {
    answer: Result<(), String>,
    sent: RefCell<Vec<(String, Vec<String>, Value)>>,
    scheduled: RefCell<Vec<AccountsScheduleInput>>,
}

impl Daemon {
    fn taking() -> Daemon {
        Daemon { answer: Ok(()), sent: RefCell::default(), scheduled: RefCell::default() }
    }

    fn refusing(why: &str) -> Daemon {
        Daemon { answer: Err(why.to_owned()), ..Daemon::taking() }
    }
}

impl SettingWrites for Daemon {
    fn write<'a>(&'a self, id: &'a tend_wire::next::SettingId, path: &'a [String], value: &'a Value) -> Call<'a, ()> {
        self.sent.borrow_mut().push((id.to_string(), path.to_vec(), value.clone()));
        Box::pin(async move { self.answer.clone() })
    }
}

impl AccountWrites for Daemon {
    fn schedule<'a>(&'a self, input: &'a AccountsScheduleInput) -> Call<'a, ()> {
        self.scheduled.borrow_mut().push(input.clone());
        Box::pin(async move { self.answer.clone() })
    }

    fn add<'a>(&'a self, _input: &'a AccountsAddInput) -> Call<'a, AccountRow> {
        Box::pin(async move { self.answer.clone().map(|()| work()) })
    }

    fn remove<'a>(&'a self, _input: &'a AccountsRemoveInput) -> Call<'a, ()> {
        Box::pin(async move { self.answer.clone() })
    }

    fn begin<'a>(&'a self, _input: &'a AccountsSignInBeginInput) -> Call<'a, SignInStarted> {
        Box::pin(async move { self.answer.clone().map(|()| SignInStarted { key: "k".to_owned(), url: "https://claude.ai/oauth".to_owned(), user_code: None }) })
    }

    fn complete<'a>(&'a self, _input: &'a AccountsSignInCompleteInput) -> Call<'a, SignInStatus> {
        Box::pin(async move { self.answer.clone().map(|()| SignInStatus::SignedIn {}) })
    }
}

fn written(daemon: &Daemon, s: &SettingView, value: Value) -> Writing {
    let mut field = Writing::of(s);
    block_on(write(daemon, &s.setting, value, &mut |change| field.apply(change)));
    field
}

#[test]
fn a_written_setting_shows_at_once_and_stays_once_the_daemon_takes_it() {
    let s = SettingView { setting: theme(), chosen: false };
    let mut field = Writing::of(&s);

    field.apply(Change::Sent(json!("dark")));
    assert_eq!((field.shown.clone(), field.chosen), (json!("dark"), true));

    let daemon = Daemon::taking();
    let field = written(&daemon, &s, json!("dark"));
    assert_eq!((field.shown, field.chosen, field.refused), (json!("dark"), true, None));
    assert_eq!(*daemon.sent.borrow(), [("appearance.theme".to_owned(), Vec::new(), json!("dark"))]);
}

#[test]
fn a_refused_write_rolls_back_to_what_showed_before_and_says_why() {
    let s = SettingView { setting: theme(), chosen: false };

    let field = written(&Daemon::refusing("dark is not offered here"), &s, json!("dark"));

    assert_eq!((field.shown, field.chosen), (json!("system"), false));
    assert_eq!(field.refused.as_deref(), Some("dark is not offered here"));
}

#[test]
fn a_cleared_setting_reads_as_its_default_again() {
    let s = chosen(theme());

    let field = written(&Daemon::taking(), &s, Value::Null);

    assert!(!field.chosen);
}

#[test]
fn json_that_does_not_parse_is_refused_before_anything_is_sent() {
    assert_eq!(parse_json(r#"{"programs": ["claude-code"]}"#), Ok(json!({"programs": ["claude-code"]})));
    assert!(parse_json("{programs").unwrap_err().starts_with("That is not JSON"));
}

fn field(page: &El) -> &El {
    page.with("data-setting")[0]
}

#[test]
fn a_setting_left_at_its_default_says_so_and_a_chosen_one_does_not() {
    let default = render(Setting, SettingProps { s: SettingView { setting: theme(), chosen: false } }, BoardPath::home());
    let mine = render(Setting, SettingProps { s: chosen(theme()) }, BoardPath::home());

    assert_eq!(default.with("data-default").len(), 1);
    assert!(mine.with("data-default").is_empty());
}

#[test]
fn each_control_draws_its_own_field() {
    let kinds = [
        (theme(), "select"),
        (setting("plan.auto", "Auto", json!(true), Control::Toggle), "input:checkbox"),
        (setting("builder.branch", "Branch prefix", json!("brian/"), Control::Text), "input:text"),
        (setting("fence.builder", "Builder's fence", json!({"programs": []}), Control::Json), "textarea"),
        (setting("calendar.token", "Calendar token", Value::Null, Control::Secret), "input:password"),
    ];
    for (entry, kind) in kinds {
        let page = render(Setting, SettingProps { s: chosen(entry.clone()) }, BoardPath::home());
        let drawn: Vec<String> = field(&page)
            .all()
            .into_iter()
            .filter(|el| ["select", "input", "textarea"].contains(&el.tag))
            .map(|el| el.attr("type").map_or_else(|| el.tag.to_owned(), |t| format!("{}:{t}", el.tag)))
            .collect();
        assert_eq!(drawn, [kind], "{}", entry.id);
    }
}

#[test]
fn a_secret_says_whether_it_is_given_and_never_shows_its_words() {
    let s = SettingView { setting: setting("calendar.token", "Calendar token", Value::Null, Control::Secret), chosen: false };
    let needed = render(Setting, SettingProps { s: s.clone() }, BoardPath::home());
    assert_eq!(needed.with("data-given")[0].words(), "Needed");

    let given = written(&Daemon::taking(), &s, json!("sk-calendar-1234"));
    assert!(given.chosen);
    assert_eq!(given.shown, Value::Null);

    let page = render(Setting, SettingProps { s: SettingView { chosen: true, ..s } }, BoardPath::home());
    assert_eq!(page.with("data-given")[0].words(), "Given");
    assert!(!page.all().iter().any(|el| el.attrs.iter().any(|(_, value)| value.contains("sk-calendar"))));
}

fn models() -> ModelsView {
    let fence = setting("fence.builder", "Builder's fence", json!({"programs": ["claude-code"]}), Control::Json);
    ModelsView {
        ladders: vec![
            LadderView {
                name: "Daily".into(),
                rungs: vec!["claude-code · own sign-in".into(), "pi · deepseek".into()],
                serves: vec!["builder".parse().unwrap(), "checker".parse().unwrap()],
            },
            LadderView { name: "Spare".into(), rungs: vec!["pi · deepseek".into()], serves: Vec::new() },
        ],
        fences: vec![
            FenceView { scarf: "builder".parse().unwrap(), fence: chosen(fence), crossings: vec![CROSSING.into()] },
            FenceView {
                scarf: "checker".parse().unwrap(),
                fence: SettingView { setting: setting("fence.checker", "Checker's fence", Value::Null, Control::Json), chosen: false },
                crossings: Vec::new(),
            },
        ],
        offered: vec!["pi: anthropic/claude-sonnet".into()],
    }
}

// traces: A20 keep "Each ladder lists the scarves it serves; a scarf never names a ladder"
#[test]
fn each_ladder_lists_the_scarves_it_serves_and_no_scarf_names_a_ladder() {
    let page = render(Models, ModelsProps { view: models() }, BoardPath::home());

    let ladders: Vec<String> = page.with("data-ladder").into_iter().map(El::words).collect();
    assert!(ladders[0].starts_with("Daily Serves Builder, Checker"), "{ladders:?}");
    assert!(ladders[1].starts_with("Spare Serves no scarf"), "{ladders:?}");
    let checker = page.with("data-fence").into_iter().find(|el| el.attr("data-fence") == Some("checker")).unwrap();
    assert!(!checker.words().contains("Daily") && !checker.words().contains("Spare"), "{}", checker.words());
}

// traces: A20 keep "Settings › Models edits each scarf's fence beside the ladders"
#[test]
fn settings_models_edits_each_scarfs_fence_beside_the_ladders_and_names_each_crossing() {
    let page = render(Models, ModelsProps { view: models() }, BoardPath::home());

    let fences: Vec<&str> = page.with("data-fence").into_iter().filter_map(|row| row.attr("data-fence")).collect();
    assert_eq!(fences, ["builder", "checker"]);
    let crossings: Vec<String> = page.with("data-crossing").into_iter().map(El::words).collect();
    assert_eq!(crossings, [CROSSING]);
}

fn hosts() -> AccountsListAnswer {
    serde_json::from_value(json!({
        "hosts": [{ "machine": "mac", "local": true, "accounts": [{
            "program": "claude-code", "name": "work", "state": "signed-in",
            "availability": [{ "kind": "scheduled", "window": "five-hour", "at": "04:00", "zone": "Europe/Zurich" }]
        }]}],
        "unreachable": []
    }))
    .unwrap()
}

fn work() -> AccountRow {
    hosts().hosts[0].accounts[0].clone()
}

// traces: A20 keep "Settings › Accounts lets a credential declare a daily reset per window"
#[test]
fn settings_accounts_lets_a_credential_declare_a_daily_reset_per_window() {
    let row = work();
    let next = with_reset(&with_reset(&row.availability, "weekly", "09:00", "Europe/Zurich"), "five-hour", "05:00", "Europe/Zurich");
    let daemon = Daemon::taking();
    let mut shown = Vec::new();

    block_on(declare(&daemon, "mac", &row, next, &mut |resets, why| shown.push((resets.iter().map(reset_words).collect::<Vec<_>>(), why))));

    let both = vec!["weekly resets daily at 09:00 (Europe/Zurich)".to_owned(), "five-hour resets daily at 05:00 (Europe/Zurich)".to_owned()];
    assert_eq!(shown, [(both, None)]);
    let sent = &daemon.scheduled.borrow()[0];
    assert_eq!((sent.machine.as_str(), sent.program.as_str(), sent.name.as_str(), sent.availability.len()), ("mac", "claude-code", "work", 2));
}

#[test]
fn a_refused_reset_shows_the_resets_as_they_were_and_why() {
    let row = work();
    let next = with_reset(&row.availability, "five-hour", "25:00", "Europe/Zurich");
    let mut shown: Vec<(Vec<CredentialAvailability>, Option<String>)> = Vec::new();

    block_on(declare(&Daemon::refusing("25:00 is not a time of day"), "mac", &row, next, &mut |resets, why| shown.push((resets, why))));

    assert_eq!(shown.last().unwrap(), &(row.availability, Some("25:00 is not a time of day".to_owned())));
}

#[test]
fn an_account_shows_each_declared_reset_in_words() {
    let page = render(Accounts, AccountsProps { hosts: hosts() }, BoardPath::home());

    let account = page.with("data-account")[0];
    assert_eq!(account.attr("data-account"), Some("Claude Code · work"));
    assert!(account.words().contains("five-hour resets daily at 04:00 (Europe/Zurich)"), "{}", account.words());
}

fn row(value: Value) -> AccountRow {
    serde_json::from_value(value).unwrap()
}

// traces: A20 keep "Settings › Accounts adds an account home for Claude Code, Codex or Pi, signs one signed out in through its program's own login, removes one, and says when a spent one is tried again (05895b88a, 8775a4dc3)"
#[test]
fn an_account_says_signed_out_or_spent_until_when_and_when_it_is_tried_again_and_offers_its_sign_in() {
    let signed_out = row(json!({ "program": "claude-code", "name": "work", "state": "signed-out", "availability": [],
        "exhausted": { "window": "signed_out", "until": null } }));
    let spent = row(json!({ "program": "codex", "name": "spare", "state": "signed-in", "availability": [],
        "exhausted": { "window": "weekly", "until": "2026-11-03T09:00:00Z" }, "nextTry": "2026-11-02T10:15:00Z" }));
    assert_eq!(state_words(&signed_out), "Signed out · sign in to use it again");
    assert_eq!(state_words(&spent), "Spent (weekly) · frees at Nov 3 09:00 UTC · tried again at Nov 2 10:15 UTC");
    assert_eq!(state_words(&work()), "Signed in");
    assert_eq!(sign_in_words(&SignInStatus::Failed { detail: "invalid code".to_owned() }).unwrap(), "The sign-in failed: invalid code");
    assert_eq!(sign_in_words(&SignInStatus::Pending {}), None);

    let hosts = AccountsListAnswer {
        hosts: vec![tend_wire::r#gen::types::AccountsListAnswerHostsItem { machine: "mac".to_owned(), local: true, accounts: vec![signed_out, spent] }],
        unreachable: Vec::new(),
    };
    let daemon = Rc::new(Daemon::taking());
    let page = render_in(Accounts, AccountsProps { hosts }, Data::fixture(), BoardPath::home(), |dom| {
        dom.provide_root_context(daemon.clone() as Rc<dyn AccountWrites>);
    });
    let accounts = page.with("data-account");
    assert_eq!(accounts.iter().map(|account| account.attr("data-account").unwrap()).collect::<Vec<_>>(), ["Claude Code · work", "Codex · spare"]);
    assert_eq!(accounts[0].with("data-sign-in").len(), 1, "a signed-out account offers its sign-in");
    assert!(accounts[1].with("data-sign-in").is_empty(), "a signed-in one does not");
    let adding = page.with("data-add-account")[0];
    let programs: Vec<String> = adding.tagged("option").into_iter().map(El::words).collect();
    assert_eq!(programs, ["Claude Code", "Codex", "Pi"]);
    assert!(adding.tagged("button")[0].words().contains("Add account"));
}

// traces: A20 not "KI-28: a press with no daemon verb"
#[test]
fn with_no_daemon_verb_bound_no_field_or_press_on_a_section_can_be_used() {
    let pages = [render(Models, ModelsProps { view: models() }, BoardPath::home()), render(Accounts, AccountsProps { hosts: hosts() }, BoardPath::home())];
    for page in pages {
        let controls: Vec<&El> = page.all().into_iter().filter(|el| ["button", "input", "select", "textarea"].contains(&el.tag)).collect();
        assert!(!controls.is_empty());
        assert!(controls.iter().all(|el| el.attr("disabled") == Some("true")), "{:?}", controls.iter().map(|el| el.tag).collect::<Vec<_>>());
    }
}

#[test]
fn with_the_daemons_verbs_bound_a_sections_fields_and_presses_are_live() {
    let daemon = Rc::new(Daemon::taking());
    let page = render_in(Models, ModelsProps { view: models() }, Data::fixture(), BoardPath::home(), |dom| {
        dom.provide_root_context(daemon.clone() as Rc<dyn SettingWrites>);
    });

    let fields: Vec<&El> = page.all().into_iter().filter(|el| el.tag == "select" || el.attr("role") == Some("switch")).collect();
    assert!(!fields.is_empty() && fields.iter().all(|el| el.attr("disabled") == Some("false")));
}

#[test]
fn the_agents_section_puts_each_setting_under_its_owners_name() {
    let settings = vec![
        chosen(setting("builder.branch", "Branch prefix", json!("brian/"), Control::Text)),
        chosen(setting("plan.auto", "Auto", json!(true), Control::Toggle)),
        chosen(setting("builder.tests", "Run tests first", json!(true), Control::Toggle)),
    ];

    let owners: Vec<(String, Vec<String>)> =
        by_owner(settings, &Data::fixture()).into_iter().map(|(owner, settings)| (owner, settings.into_iter().map(|s| s.setting.label).collect())).collect();

    assert_eq!(owners, [("Builder".to_owned(), vec!["Branch prefix".to_owned(), "Run tests first".to_owned()]), ("plan".to_owned(), vec!["Auto".to_owned()])]);
}

#[test]
fn a_section_with_no_way_to_read_it_says_so() {
    let page = render(SettingsSection, SettingsSectionProps { section: Section::Models }, BoardPath::home());

    assert_eq!(page.with("data-own")[0].words(), "These settings are not reachable from here");
}

#[test]
fn home_scarves_lists_home_code_tendies_and_base_scarves_leaves_out_code_only_and_home() {
    let scarves = render(SettingsSection, SettingsSectionProps { section: Section::HomeScarves }, BoardPath::home());
    assert_eq!(scarves.with("data-setrow").len(), Data::fixture().home_code_tendies().count());

    let base = render(SettingsSection, SettingsSectionProps { section: Section::BaseScarves }, BoardPath::home());
    let names: Vec<String> = base.with("data-base-scarf").iter().map(|card| card.tagged("b")[0].words()).collect();
    assert!(!names.is_empty() && !names.contains(&"Home".to_owned()), "{names:?}");
    assert!(base.with("data-fold").is_empty(), "each scarf's own settings have their own region now");
}

#[test]
fn this_mac_gathers_its_install_and_storage_in_one_region() {
    let page = render(SettingsSection, SettingsSectionProps { section: Section::ThisMac }, BoardPath::home());

    assert_eq!(page.with("data-own").len(), 1);
}

#[test]
fn your_hours_show_the_hours_the_setting_holds() {
    let s = chosen(setting("hours.week", "Working hours", serde_json::json!({ "start": 9, "end": 18 }), Control::Json));

    let page = render(tend_app::catalog::settings::home::Hours, tend_app::catalog::settings::home::HoursProps { s }, BoardPath::home());

    let selected: Vec<String> = page.tagged("option").iter().filter(|option| option.attr("selected") == Some("true")).map(|option| option.words()).collect();
    assert_eq!(selected, ["09:00", "18:00"]);
}

// Rows 14-15 of the first try: a fence is a table, never JSON typed by hand.
#[test]
fn the_fence_table_has_a_row_per_scarf_and_a_choice_per_program_and_no_typed_field() {
    let page = render(Models, ModelsProps { view: models() }, BoardPath::home());

    let table = page.with("data-settings-table").into_iter().find(|el| el.attr("data-settings-table") == Some("fences")).unwrap();
    let heads: Vec<String> = table.tagged("th").into_iter().map(El::words).collect();
    assert_eq!(heads, ["Scarf", "claude-code", "pi"]);
    let rows = table.with("data-fence");
    assert_eq!(rows.len(), 2);
    assert!(rows.iter().all(|row| row.tagged("select").len() == 2));
    let builder_pi: Vec<String> =
        rows[0].tagged("select")[1].tagged("option").iter().filter(|o| o.attr("selected") == Some("true")).map(|o| o.words()).collect();
    assert_eq!(builder_pi, ["Not allowed"], "the builder's fence lists claude-code alone");
    assert!(page.tagged("textarea").is_empty());
}

#[test]
fn the_models_on_offer_are_a_row_each_with_a_switch_per_agent_scarf_for_its_provider() {
    let page = render(Models, ModelsProps { view: models() }, BoardPath::home());

    let rows = page.with("data-offered");
    assert_eq!(rows.iter().map(|row| row.attr("data-offered").unwrap()).collect::<Vec<_>>(), ["pi: anthropic/claude-sonnet"]);
    let switches: Vec<&str> = rows[0].all().into_iter().filter(|el| el.attr("role") == Some("switch")).filter_map(|el| el.attr("aria-label")).collect();
    let agents = models().fences.iter().filter(|fence| Data::fixture().scarves.iter().any(|info| info.id == fence.scarf && !info.code_only)).count();
    assert_eq!(switches.len(), agents);
    assert!(switches.iter().all(|label| label.ends_with("may reach anthropic")), "{switches:?}");
}

#[test]
fn a_choice_in_the_fence_table_writes_the_fence_it_means() {
    let known = ["claude-code".to_owned(), "codex".to_owned(), "pi".to_owned()];
    let open = Value::Null;

    assert_eq!(choice_of(&open, "codex"), "any");
    let no_codex = with_choice(&open, "codex", "off", &known);
    assert_eq!(no_codex, json!({ "programs": ["claude-code", "pi"] }));
    assert_eq!(choice_of(&no_codex, "codex"), "off");
    let own_pi = with_choice(&no_codex, "pi", "own", &known);
    assert_eq!(own_pi, json!({ "programs": ["claude-code", "pi"], "kinds": { "pi": ["own"] } }));
    assert_eq!(choice_of(&own_pi, "pi"), "own");
    assert_eq!(with_choice(&own_pi, "codex", "any", &known), json!({ "programs": ["claude-code", "pi", "codex"], "kinds": { "pi": ["own"] } }));
    assert_eq!(choice_of(&json!({ "kinds": { "pi": ["home", "tag"] } }), "pi"), "home+tag");
}

#[test]
fn a_provider_switch_adds_or_drops_the_provider_from_the_fence() {
    let denied = with_reach(&Value::Null, "openai", false);
    assert_eq!(denied, json!({ "denyProviders": ["openai"] }));
    assert!(!reaches(&denied, "openai") && reaches(&denied, "anthropic"));
    assert_eq!(with_reach(&denied, "openai", true), json!({}));
}

#[test]
fn an_owned_region_shows_its_owners_and_never_a_fence_or_a_new_gardens_default() {
    let settings = vec![
        chosen(setting("builder.repository", "Repository", json!("x"), Control::Text)),
        chosen(setting("databases.cli", "CLI", json!("pg"), Control::Text)),
        chosen(setting("sweep.idle-days", "Idle days", json!(3), Control::Json)),
        chosen(setting("fence.builder", "Fence", Value::Null, Control::Json)),
        chosen(setting("gardens.newSafety", "Safety", json!("reviewing"), Control::Json)),
    ];
    let data = Data::fixture();
    let ids = |owners: Owners, named: &[String]| -> Vec<String> {
        owned_by(settings.clone(), &owners, named, &data).into_iter().map(|s| s.setting.id.to_string()).collect()
    };

    assert_eq!(ids(Owners::Named(vec!["databases".into()]), &[]), ["databases.cli"]);
    assert_eq!(ids(Owners::Scarves, &[]), ["builder.repository"]);
    assert_eq!(ids(Owners::Rest, &["databases".to_owned()]), ["sweep.idle-days"]);
}

#[test]
fn each_scarfs_own_settings_are_a_table_row_per_scarf() {
    let settings = vec![
        chosen(setting("builder.repository", "Repository", json!("x"), Control::Text)),
        chosen(setting("builder.tests", "Run tests first", json!(true), Control::Toggle)),
        chosen(setting("sweep.idle-days", "Idle days", json!(3), Control::Json)),
    ];

    let page = render(ScarfTable, ScarfTableProps { settings }, BoardPath::home());

    let rows = page.with("data-scarf-settings");
    assert_eq!(rows.iter().map(|row| row.attr("data-scarf-settings").unwrap()).collect::<Vec<_>>(), ["builder"]);
    assert_eq!(rows[0].with("data-setting").len(), 2);
}

#[test]
fn the_settings_template_puts_its_regions_on_seven_pages_in_order() {
    let templates = tend_view::Templates::new(tend_view::fixture::templates()).unwrap();

    let pages = tend_app::board::pages::of(templates.for_subject(&tend_view::Subject::Settings));

    let databases = templates
        .for_subject(&tend_view::Subject::Settings)
        .regions
        .iter()
        .find_map(|region| match &region.source {
            tend_wire::next::Source::Section(Section::Owned { page, owners: Owners::Named(names) }) if names == &["databases"] => Some(page.clone()),
            _ => None,
        })
        .unwrap();
    assert_eq!(pages, ["General", "This Mac", "Models", "Scarves", "Safety", databases.as_str(), "Updates"]);
    assert!(tend_app::board::pages::of(templates.for_subject(&tend_view::Subject::Home)).is_empty(), "Home is one grid");
}
