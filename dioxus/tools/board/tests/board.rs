#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use tend_sdk::testing::{Garden, fixture};

use tend_sdk::wire::Source;
use tend_sdk::{Answer, Cx, Hand, LibraryCall, PageBody, PageId, RefusalKind, RegionId, ScarfId, SessionId, ThreadId, ToolId};

fn garden() -> Garden {
    Garden::new(
        vec![tool_board::toolset()],
        vec![fixture::scarf(
            "builder",
            &["board.page", "board.reply", "board.resolve", "board.saveTemplate", "board.saveComponent", "board.library", "board.place", "board.joinTemplate"],
            Vec::new(),
        )],
    )
}

fn agent(garden: &Garden) -> Cx {
    garden.wear_as(&ScarfId::from_static("builder"), Hand::Session(SessionId::from_static("s-pager"))).unwrap()
}

fn call(cx: &Cx, tool: &str, input: Value) -> Answer {
    block_on(cx.call(&ToolId::parse(tool).unwrap(), input))
}

fn refused_as(answer: &Answer) -> Option<&RefusalKind> {
    match answer {
        Answer::Refused(refusal) => Some(&refusal.kind),
        Answer::Done(_) | Answer::Queued(_) => None,
    }
}

// traces: T16 keep "A page, a reply and a resolve go through `Cx::page`, `Cx::reply` and `Cx::resolve` as the calling session"
#[test]
fn a_page_a_reply_and_a_resolve_go_through_cx_as_the_calling_session() {
    let garden = garden();
    let cx = agent(&garden);

    let drawn = call(&cx, "board.page", json!({ "region": "card", "page": "report", "html": "<p id=\"total\">42</p>" }));
    let replied = call(&cx, "board.reply", json!({ "thread": "t-1", "body": "net, yes" }));
    let resolved = call(&cx, "board.resolve", json!({ "thread": "t-1" }));

    assert!(matches!(drawn, Answer::Done(_)), "{drawn:?}");
    assert!(matches!(replied, Answer::Done(_)), "{replied:?}");
    assert!(matches!(resolved, Answer::Done(_)), "{resolved:?}");
    let record = garden.record();
    let by = Hand::Session(SessionId::from_static("s-pager"));
    assert_eq!(
        record.pages,
        [(by.clone(), RegionId::parse("card").unwrap(), PageId::parse("report").unwrap(), PageBody::Html("<p id=\"total\">42</p>".to_owned()))]
    );
    let thread = ThreadId::parse("t-1").unwrap();
    assert_eq!(record.comments, [(by.clone(), thread.clone(), Some("net, yes".to_owned())), (by, thread, None)]);
}

// traces: T16 not "Shape ops"
#[test]
fn a_page_carrying_shape_ops_is_refused_and_draws_nothing() {
    let garden = garden();
    let cx = agent(&garden);

    let shapes = json!({ "region": "card", "page": "report", "html": "<p>a</p>", "ops": [{ "op": "add", "shape": { "id": "box", "kind": "rect" } }] });
    let drawn = call(&cx, "board.page", shapes);

    assert_eq!(refused_as(&drawn), Some(&RefusalKind::Invalid));
    assert!(garden.record().pages.is_empty());
}

// traces: T16 keep "A page is written as html or as markdown, exactly one"
#[test]
fn a_page_written_as_both_or_neither_is_refused_and_draws_nothing() {
    let garden = garden();
    let cx = agent(&garden);

    let both = call(&cx, "board.page", json!({ "region": "card", "page": "report", "html": "<p>a</p>", "markdown": "a" }));
    let neither = call(&cx, "board.page", json!({ "region": "card", "page": "report" }));

    assert_eq!(refused_as(&both), Some(&RefusalKind::Invalid));
    assert_eq!(refused_as(&neither), Some(&RefusalKind::Invalid));
    assert!(garden.record().pages.is_empty());
}

// traces: T16 keep "A save and a read of the library go through `Cx::library` as the calling session"
#[test]
fn a_save_and_a_read_of_the_library_go_through_cx_as_the_calling_session() {
    let garden = garden();
    let cx = agent(&garden);

    let template = call(&cx, "board.saveTemplate", json!({ "name": "Billing board", "sources": { "card": "notes" } }));
    let component = call(&cx, "board.saveComponent", json!({ "region": "card", "name": "Our notes", "source": "notes" }));
    let read = call(&cx, "board.library", json!({}));

    assert!(matches!(template, Answer::Done(_)), "{template:?}");
    assert!(matches!(component, Answer::Done(_)), "{component:?}");
    assert!(matches!(read, Answer::Done(_)), "{read:?}");
    let by = Hand::Session(SessionId::from_static("s-pager"));
    let card = RegionId::parse("card").unwrap();
    assert_eq!(
        garden.record().library,
        [
            (by.clone(), LibraryCall::SaveTemplate { name: "Billing board".to_owned(), sources: BTreeMap::from([(card.clone(), Source::Notes)]) }),
            (by.clone(), LibraryCall::SaveComponent { region: card, name: "Our notes".to_owned(), source: Some(Source::Notes) }),
            (by, LibraryCall::List),
        ]
    );
}

// traces: T16 keep "A placing and a joining go through `Cx::library` as the calling session"
#[test]
fn placing_a_component_and_joining_one_to_a_template_go_through_cx_as_the_calling_session() {
    let garden = garden();
    let cx = agent(&garden);

    let placed = call(&cx, "board.place", json!({ "region": "card", "component": "pr-checks" }));
    let joined = call(&cx, "board.joinTemplate", json!({ "component": "pr-checks", "template": "billing-board" }));
    let drawn = call(&cx, "board.place", json!({ "region": "card", "component": "pr-checks", "source": "notes" }));

    assert!(matches!(placed, Answer::Done(_)), "{placed:?}");
    assert!(matches!(joined, Answer::Done(_)), "{joined:?}");
    assert_eq!(refused_as(&drawn), Some(&RefusalKind::Invalid), "a placing names no source: the component's is kept");
    let by = Hand::Session(SessionId::from_static("s-pager"));
    let component = tend_sdk::ComponentId::parse("pr-checks").unwrap();
    assert_eq!(
        garden.record().library,
        [
            (by.clone(), LibraryCall::Place { region: RegionId::parse("card").unwrap(), component: component.clone() }),
            (by, LibraryCall::Join { component, template: tend_sdk::TemplateId::parse("billing-board").unwrap() }),
        ]
    );
}

// traces: T16 keep "A save and a read of the library go through `Cx::library` as the calling session"
#[test]
fn a_save_naming_no_region_or_an_unknown_field_is_refused_and_saves_nothing() {
    let garden = garden();
    let cx = agent(&garden);

    let nameless = call(&cx, "board.saveComponent", json!({ "name": "Our notes" }));
    let stray = call(&cx, "board.saveTemplate", json!({ "name": "Billing board", "html": "<p>a</p>" }));

    assert_eq!(refused_as(&nameless), Some(&RefusalKind::Invalid));
    assert_eq!(refused_as(&stray), Some(&RefusalKind::Invalid));
    assert!(garden.record().library.is_empty());
}
