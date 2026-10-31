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
use tend_app::catalog::settings::accounts::{AccountWrites, Accounts, AccountsProps, declare, reset_words, with_reset};
use tend_app::catalog::settings::agents::by_owner;
use tend_app::catalog::settings::models::{Crossing, FenceView, LadderView, Models, ModelsProps, ModelsView};
use tend_app::catalog::settings::{SettingsSection, SettingsSectionProps};
use tend_view::{BoardPath, Data};
use tend_wire::r#gen::types::{AccountRow, AccountsListAnswer, AccountsScheduleInput, CredentialAvailability};
use tend_wire::next::{Control, Setting as SettingEntry, SettingsSection as Section};

fn setting(id: &str, label: &str, value: Value, control: Control) -> SettingEntry {
    SettingEntry { id: id.parse().unwrap(), path: Vec::new(), label: label.to_owned(), value, control }
}

fn chosen(entry: SettingEntry) -> SettingView {
    SettingView { setting: entry, chosen: true }
}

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
                rungs: vec!["Claude Code · opus".into(), "Pi · deepseek".into()],
                serves: vec!["builder".parse().unwrap(), "checker".parse().unwrap()],
            },
            LadderView { name: "Spare".into(), rungs: vec!["Pi · deepseek".into()], serves: Vec::new() },
        ],
        fences: vec![
            FenceView {
                scarf: "builder".parse().unwrap(),
                fence: chosen(fence),
                crossings: vec![Crossing {
                    ladder: "Daily".into(),
                    rung: "Pi · deepseek".into(),
                    why: "Pi is not a program the fence allows".into(),
                    remedy: "Add pi to the fence's programs, or take the rung off Daily".into(),
                }],
            },
            FenceView {
                scarf: "checker".parse().unwrap(),
                fence: SettingView { setting: setting("fence.checker", "Checker's fence", Value::Null, Control::Json), chosen: false },
                crossings: Vec::new(),
            },
        ],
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

    let fences: Vec<&str> = page.with("data-fence").into_iter().flat_map(|fence| fence.with("data-setting")).filter_map(|el| el.attr("data-setting")).collect();
    assert_eq!(fences, ["fence.builder", "fence.checker"]);
    let crossings: Vec<String> = page.with("data-crossing").into_iter().map(El::words).collect();
    assert_eq!(
        crossings,
        ["Daily crosses Builder's fence at Pi · deepseek: Pi is not a program the fence allows. Add pi to the fence's programs, or take the rung off Daily"]
    );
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
    assert_eq!(account.attr("data-account"), Some("claude-code · work"));
    assert!(account.words().contains("five-hour resets daily at 04:00 (Europe/Zurich)"), "{}", account.words());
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

    let fields: Vec<&El> = page.all().into_iter().filter(|el| el.tag == "textarea").collect();
    assert!(fields.iter().all(|el| el.attr("disabled") == Some("false")));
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
