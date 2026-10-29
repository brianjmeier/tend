#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use futures::channel::{mpsc, oneshot};
use futures::executor::LocalPool;
use futures::task::LocalSpawnExt;
use tend_app::catalog::conversation::composer::{
    Call, Change, ComposerPorts, Composing, Drafts, STOP_GRACE, Turns, draft_store, edit, keep_drafts, restore, send, stop,
};
use tend_wire::next::SessionId;
use tend_world::{FakeWorld, Files};

/// The daemon as the composer sees it: it takes prompts (or refuses them), and answers a Stop
/// when the test says so.
#[derive(Default)]
struct Daemon {
    prompts: RefCell<Vec<String>>,
    refuse: RefCell<Option<String>>,
    stop_answers: RefCell<Option<oneshot::Receiver<Vec<String>>>>,
}

impl Daemon {
    fn answer_stop_when_told(&self) -> oneshot::Sender<Vec<String>> {
        let (tx, rx) = oneshot::channel();
        *self.stop_answers.borrow_mut() = Some(rx);
        tx
    }
}

impl Turns for Daemon {
    fn prompt<'a>(&'a self, _session: &'a SessionId, words: &'a str) -> Call<'a, ()> {
        Box::pin(async move {
            match self.refuse.borrow().clone() {
                Some(why) => Err(why),
                None => {
                    self.prompts.borrow_mut().push(words.to_owned());
                    Ok(())
                }
            }
        })
    }

    fn stop<'a>(&'a self, _session: &'a SessionId) -> Call<'a, Vec<String>> {
        let answer = self.stop_answers.borrow_mut().take();
        Box::pin(async move {
            match answer {
                Some(answer) => answer.await.map_err(|_| "the daemon went away".to_owned()),
                None => Ok(Vec::new()),
            }
        })
    }
}

struct App {
    world: FakeWorld,
    daemon: Rc<Daemon>,
    ports: ComposerPorts,
    session: SessionId,
    composing: Rc<RefCell<Composing>>,
    pool: LocalPool,
    keep: mpsc::UnboundedSender<String>,
}

fn drafts_in(files: Arc<dyn Files>) -> Drafts {
    draft_store(files, PathBuf::from("/app/drafts"))
}

impl App {
    fn new() -> App {
        App::over(FakeWorld::new())
    }

    /// The app started over the files a previous run left.
    fn over(world: FakeWorld) -> App {
        let daemon = Rc::new(Daemon::default());
        let ports = ComposerPorts {
            turns: daemon.clone(),
            drafts: drafts_in(world.world.files.clone()),
            clock: world.world.clock.clone(),
            timers: world.world.timers.clone(),
        };
        let session = SessionId::parse("s-quiet-heron").unwrap();
        let composing = Rc::new(RefCell::new(Composing::default()));
        let pool = LocalPool::new();
        let (keep, drafts) = mpsc::unbounded();
        let app = App { world, daemon, ports, session, composing, pool, keep };
        let (ports, session, mut apply) = (app.ports.clone(), app.session.clone(), app.applier());
        app.pool.spawner().spawn_local(async move { keep_drafts(&ports, &session, drafts, &mut apply).await }).unwrap();
        app
    }

    fn applier(&self) -> impl FnMut(Change) -> String + 'static {
        let composing = self.composing.clone();
        move |change| {
            let mut composing = composing.borrow_mut();
            composing.apply(change);
            composing.text.clone()
        }
    }

    fn settle(&mut self) {
        self.pool.run_until_stalled();
    }

    fn restore(&mut self) {
        let (ports, session, mut apply) = (self.ports.clone(), self.session.clone(), self.applier());
        self.pool.spawner().spawn_local(async move { restore(&ports, &session, &mut apply).await }).unwrap();
        self.settle();
    }

    fn types(&mut self, words: &str) {
        let keep = self.keep.clone();
        edit(words.to_owned(), &mut self.applier(), &move |words| keep.unbounded_send(words).unwrap());
        self.settle();
    }

    fn presses_send(&mut self) {
        let (ports, session, mut apply, keep) = (self.ports.clone(), self.session.clone(), self.applier(), self.keep.clone());
        let words = self.composing.borrow().text.clone();
        self.pool
            .spawner()
            .spawn_local(async move { send(&ports, &session, words, &mut apply, &move |words| keep.unbounded_send(words).unwrap()).await })
            .unwrap();
        self.settle();
    }

    fn presses_stop(&mut self) {
        let (ports, session, mut apply) = (self.ports.clone(), self.session.clone(), self.applier());
        self.pool.spawner().spawn_local(async move { stop(&ports, &session, &mut apply).await }).unwrap();
        self.settle();
    }

    fn wait(&mut self, by: Duration) {
        self.world.clock.advance(by);
        self.settle();
    }

    fn turn_ends(&mut self) {
        self.composing.borrow_mut().apply(Change::TurnEnded);
    }

    fn shown(&self) -> Composing {
        self.composing.borrow().clone()
    }

    fn status(&self, running: bool) -> Option<&'static str> {
        self.composing.borrow().status(running)
    }

    fn kept_draft(&mut self) -> String {
        let (drafts, session) = (self.ports.drafts.clone(), self.session.clone());
        self.pool.run_until(async move { drafts.read(&session).await }).unwrap()
    }
}

#[test]
fn the_persons_words_go_out_as_their_turn_and_leave_an_empty_composer_and_no_draft() {
    let mut app = App::new();
    app.types("Run the tests");

    app.presses_send();

    assert_eq!(*app.daemon.prompts.borrow(), vec!["Run the tests".to_owned()]);
    assert_eq!(app.shown().text, "");
    assert_eq!(app.kept_draft(), "");
}

#[test]
fn an_empty_composer_sends_nothing() {
    let mut app = App::new();
    app.types("  \n");

    app.presses_send();

    assert!(app.daemon.prompts.borrow().is_empty());
}

// traces: A11 keep "\"Stopping…\" clears on the stop's answer; \"Still stopping…\" shows if the turn outlives the grace"
#[test]
fn stopping_shows_until_the_stop_is_answered_and_still_stopping_once_the_turn_outlives_the_grace() {
    let mut app = App::new();
    let answer = app.daemon.answer_stop_when_told();

    app.presses_stop();
    assert_eq!(app.status(true), Some("Stopping…"));

    answer.send(Vec::new()).unwrap();
    app.settle();
    assert_eq!(app.status(true), None);

    app.wait(STOP_GRACE - Duration::from_millis(1));
    assert_eq!(app.status(true), None);

    app.wait(Duration::from_millis(1));
    assert_eq!(app.status(true), Some("Still stopping…"));

    app.turn_ends();
    assert_eq!(app.status(true), None);
}

#[test]
fn a_turn_that_ends_within_the_grace_never_reads_still_stopping_on_the_next_turn() {
    let mut app = App::new();

    app.presses_stop();
    app.turn_ends();
    app.wait(STOP_GRACE);

    assert_eq!(app.status(true), None);
}

#[test]
fn a_refused_stop_clears_stopping_and_says_why() {
    let mut app = App::new();
    drop(app.daemon.answer_stop_when_told());

    app.presses_stop();

    assert_eq!(app.status(true), None);
    assert_eq!(app.shown().refused.as_deref(), Some("the daemon went away"));
}

#[test]
fn words_a_stop_takes_back_return_to_the_composer() {
    let mut app = App::new();
    let answer = app.daemon.answer_stop_when_told();

    app.presses_stop();
    answer.send(vec!["Look at the flaky test".to_owned()]).unwrap();
    app.settle();

    assert_eq!(app.shown().text, "Look at the flaky test");
}

// traces: A11 not "KI-1: a Stop latch in the client"
#[test]
fn a_send_while_stopping_and_after_the_stop_reaches_the_daemon() {
    let mut app = App::new();
    let answer = app.daemon.answer_stop_when_told();
    app.presses_stop();

    app.types("Actually, keep going");
    app.presses_send();
    answer.send(Vec::new()).unwrap();
    app.settle();
    app.types("And then push");
    app.presses_send();

    assert_eq!(*app.daemon.prompts.borrow(), vec!["Actually, keep going".to_owned(), "And then push".to_owned()]);
}

// traces: A11 not "KI-26 lost drafts"
#[test]
fn half_typed_words_survive_a_restart_of_the_app() {
    let mut first = App::new();
    first.types("Half a");
    first.types("Half a thought");
    let world = first.world;

    let mut second = App::over(world);
    second.restore();

    assert_eq!(second.shown().text, "Half a thought");
}

#[test]
fn a_send_the_daemon_never_takes_keeps_the_words_in_the_composer_and_the_draft() {
    let mut app = App::new();
    app.types("Deploy the preview");
    *app.daemon.refuse.borrow_mut() = Some("socket: connection refused".to_owned());

    app.presses_send();

    assert_eq!(app.shown().text, "Deploy the preview");
    assert_eq!(app.shown().refused.as_deref(), Some("socket: connection refused"));
    assert_eq!(app.kept_draft(), "Deploy the preview");
}

#[test]
fn a_kept_draft_never_overwrites_what_the_person_has_already_typed() {
    let mut first = App::new();
    first.types("old words");
    let mut second = App::over(first.world);
    second.types("new words");

    second.restore();

    assert_eq!(second.shown().text, "new words");
}

#[test]
fn words_typed_while_a_send_is_out_stay_after_it_lands() {
    let mut app = App::new();
    app.types("first");
    let words = app.shown().text;
    app.types("first, then more");

    app.composing.borrow_mut().apply(Change::Sent(words));

    assert_eq!(app.shown().text, "first, then more");
}

#[test]
fn the_composer_mounts_on_the_contexts_the_app_provides_and_offers_stop_while_its_agent_works() {
    use dioxus::dioxus_core::{DynamicNode, TemplateNode, VNode};
    use dioxus::prelude::*;
    use tend_app::catalog::conversation::composer::{Composer, ComposerProps};

    fn texts(dom: &VirtualDom, vnode: &VNode, at: &TemplateNode, out: &mut Vec<String>) {
        match at {
            TemplateNode::Element { children, .. } => children.iter().for_each(|child| texts(dom, vnode, child, out)),
            TemplateNode::Text { text } => out.push((*text).to_owned()),
            TemplateNode::Dynamic { id } => match &vnode.dynamic_nodes[*id] {
                DynamicNode::Fragment(nodes) => nodes.iter().for_each(|nested| nested.template.roots.iter().for_each(|root| texts(dom, nested, root, out))),
                DynamicNode::Component(component) => {
                    let inner = component.mounted_scope(*id, vnode, dom).unwrap().root_node();
                    inner.template.roots.iter().for_each(|root| texts(dom, inner, root, out));
                }
                DynamicNode::Text(_) | DynamicNode::Placeholder(_) => {}
            },
        }
    }
    let shown = |session: &str| {
        let app = App::new();
        let mut dom = VirtualDom::new_with_props(Composer, ComposerProps { session: SessionId::parse(session).unwrap() });
        let data = dom.in_scope(ScopeId::ROOT, || Signal::new(tend_view::Data::fixture()));
        dom.provide_root_context(data);
        dom.provide_root_context(app.ports.clone());
        dom.rebuild_in_place();
        let root = dom.base_scope().root_node();
        let mut out = Vec::new();
        root.template.roots.iter().for_each(|at| texts(&dom, root, at, &mut out));
        out
    };
    let working = tend_view::Data::fixture().agents.into_iter().find(|agent| matches!(agent.state, tend_wire::next::WorkState::Working { .. })).unwrap();
    let idle = tend_view::Data::fixture().agents.into_iter().find(|agent| agent.state == tend_wire::next::WorkState::Idle).unwrap();

    assert_eq!(shown(working.session.as_str()), vec!["Send", "Stop"]);
    assert_eq!(shown(idle.session.as_str()), vec!["Send"]);
}
