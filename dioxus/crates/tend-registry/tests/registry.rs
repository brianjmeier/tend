//! The registry as R2 and admission read it: every compiled tool and scarf, the tools each scarf
//! picks, and the clashes it refuses to be built over.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fmt::Debug;
use std::str::FromStr;

use futures::FutureExt;
use futures::future::ready;
use serde_json::json;
use tend_registry::{Clash, Registry};
use tend_sdk::testing::fixture;
use tend_sdk::{Answer, Control, Done, ScarfBook, SettingDecl, Toolset};

fn id<T: FromStr<Err = E>, E: Debug>(text: &str) -> T {
    text.parse().unwrap()
}

fn tools(names: &[&str]) -> Toolset {
    fixture::toolset(names.iter().map(|name| fixture::tool(name, |_, _| ready(Answer::Done(Done::new("ran", true))).boxed())).collect())
}

#[test]
fn each_scarf_lists_the_tools_it_picks_and_its_declarations() {
    let mut planner = fixture::scarf("planner", &["plan.read", "plan.write"], Vec::new());
    let budget = SettingDecl { id: id("planner.budget"), label: "Budget".to_owned(), default: json!(3), control: Control::Toggle };
    planner.settings.push(budget.clone());
    let registry = Registry::new(vec![tools(&["plan.read", "plan.write", "hours.now"])], vec![planner, fixture::scarf("idle", &[], Vec::new())]).unwrap();

    assert_eq!(registry.tools_for(&id("planner")), [id("plan.read"), id("plan.write")]);
    assert!(registry.tools_for(&id("idle")).is_empty());
    assert!(registry.tools_for(&id("nobody")).is_empty(), "a scarf the registry does not hold picks nothing");
    assert_eq!(registry.scarf(&id("planner")).map(|scarf| scarf.settings.clone()), Some(vec![budget]));
    assert!(registry.scarf(&id("nobody")).is_none());
}

#[test]
fn the_registry_is_the_scarf_book_admission_reads() {
    let registry = Registry::new(vec![tools(&["echo"])], vec![fixture::scarf("echoer", &["echo"], Vec::new())]).unwrap();
    let book: &dyn ScarfBook = &registry;

    assert_eq!(book.scarf(&id("echoer")).map(|scarf| scarf.tools.clone()), Some(vec![id("echo")]));
    assert_eq!(book.input(&id("echo")), Some(fixture::tool("echo", |_, _| ready(Answer::Done(Done::new("ran", true))).boxed()).input()));
    assert_eq!(book.input(&id("hours.later")), None, "a tool no toolset has has no input");
}

#[test]
fn the_registry_lists_every_scarf_it_compiled_in_id_order() {
    let registry = Registry::new(Vec::new(), ["scout", "helper", "planner"].map(|scarf| fixture::scarf(scarf, &[], Vec::new())).into()).unwrap();
    let book: &dyn ScarfBook = &registry;

    let listed: Vec<&str> = book.scarves().into_iter().map(|scarf| scarf.as_str()).collect();

    assert_eq!(listed, ["helper", "planner", "scout"]);
}

#[test]
fn a_scarf_that_picks_a_tool_no_toolset_has_is_a_clash() {
    let built = Registry::new(vec![tools(&["plan.read"])], vec![fixture::scarf("planner", &["plan.read", "plan.wirte"], Vec::new())]);

    let clash = built.err().unwrap();
    assert_eq!(clash, Clash::Unpicked { scarf: id("planner"), tool: id("plan.wirte") });
    assert_eq!(clash.to_string(), "planner picks plan.wirte, which no toolset has");
}

#[test]
fn two_tools_or_two_scarves_under_one_id_are_a_clash() {
    let tools_twice = Registry::new(vec![tools(&["echo"]), tools(&["echo"])], Vec::new());
    let scarves_twice = Registry::new(Vec::new(), vec![fixture::scarf("twin", &[], Vec::new()), fixture::scarf("twin", &[], Vec::new())]);

    assert_eq!(tools_twice.err(), Some(Clash::TwoTools(id("echo"))));
    assert_eq!(scarves_twice.err(), Some(Clash::TwoScarves(id("twin"))));
}

// traces: D4 not "Runtime loading, hot reload, discovery workers"
#[test]
fn a_registry_is_built_once_from_the_compiled_toolsets_and_scarves_alone() {
    let scarves = || vec![fixture::scarf("echoer", &["echo"], Vec::new())];
    let first = Registry::new(vec![tools(&["echo"])], scarves()).unwrap();
    let second = Registry::new(vec![tools(&["echo"])], scarves()).unwrap();

    assert_eq!(first.tools_for(&id("echoer")), second.tools_for(&id("echoer")), "the same compiled values make the same registry");
}
