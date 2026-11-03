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
    Call, Change, ComposerPorts, Composing, DraftOf, Drafts, OfferedModel, STOP_GRACE, Starting, Starts, Turns, delivery_of, draft_store, edit, keep_drafts,
    restore, send, start, steer, stop,
};
use tend_wire::r#gen::types::SessionsPromptInputDelivery;
use tend_wire::next::{ERRANDS, ScarfId, SessionId, WorkState};
use tend_world::{FakeWorld, Files};

/// The daemon as the composer sees it: it takes prompts (or refuses them), and answers a Stop
/// when the test says so.
#[derive(Default)]
struct Daemon {
    prompts: RefCell<Vec<String>>,
    steers: RefCell<Vec<String>>,
    starts: RefCell<Vec<String>>,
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

    fn steer<'a>(&'a self, _session: &'a SessionId, words: &'a str) -> Call<'a, ()> {
        Box::pin(async move {
            match self.refuse.borrow().clone() {
                Some(why) => Err(why),
                None => {
                    self.steers.borrow_mut().push(words.to_owned());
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

impl Starts for Daemon {
    fn models(&self) -> Call<'_, Vec<OfferedModel>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    fn start<'a>(&'a self, _starting: Starting<'a>, words: &'a str) -> Call<'a, SessionId> {
        Box::pin(async move {
            if let Some(why) = self.refuse.borrow().clone() {
                return Err(why);
            }
            self.starts.borrow_mut().push(words.to_owned());
            Ok(SessionId::parse(format!("s-agent-{}", self.starts.borrow().len())).unwrap())
        })
    }

    fn machines(&self) -> Call<'_, Vec<String>> {
        Box::pin(async { Ok(Vec::new()) })
    }
}

struct App {
    world: FakeWorld,
    daemon: Rc<Daemon>,
    ports: ComposerPorts,
    session: SessionId,
    of: DraftOf,
    opened: Rc<RefCell<Vec<SessionId>>>,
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

    /// The composer of a New press: the draft of an agent not started yet.
    fn new_agent(world: FakeWorld) -> App {
        App::drafting(world, DraftOf::NewAgent)
    }

    /// The app started over the files a previous run left.
    fn over(world: FakeWorld) -> App {
        let session = SessionId::parse("s-quiet-heron").unwrap();
        App::drafting(world, DraftOf::Session(session))
    }

    fn drafting(world: FakeWorld, of: DraftOf) -> App {
        let daemon = Rc::new(Daemon::default());
        let ports = ComposerPorts {
            turns: daemon.clone(),
            drafts: drafts_in(world.world.files.clone()),
            clock: world.world.clock.clone(),
            timers: world.world.timers.clone(),
        };
        let session = SessionId::parse("s-quiet-heron").unwrap();
        let opened = Rc::default();
        let composing = Rc::new(RefCell::new(Composing::default()));
        let pool = LocalPool::new();
        let (keep, drafts) = mpsc::unbounded();
        let app = App { world, daemon, ports, session, of, opened, composing, pool, keep };
        let (kept, of, mut apply) = (app.ports.drafts.clone(), app.of.clone(), app.applier());
        app.pool.spawner().spawn_local(async move { keep_drafts(&kept, &of, drafts, &mut apply).await }).unwrap();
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
        let (drafts, of, mut apply) = (self.ports.drafts.clone(), self.of.clone(), self.applier());
        self.pool.spawner().spawn_local(async move { restore(&drafts, &of, &mut apply).await }).unwrap();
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

    fn presses_steer(&mut self) {
        let (ports, session, mut apply, keep) = (self.ports.clone(), self.session.clone(), self.applier(), self.keep.clone());
        let words = self.composing.borrow().text.clone();
        self.pool
            .spawner()
            .spawn_local(async move { steer(&ports, &session, words, &mut apply, &move |words| keep.unbounded_send(words).unwrap()).await })
            .unwrap();
        self.settle();
    }

    fn presses_start(&mut self) {
        let (daemon, mut apply, keep, opened) = (self.daemon.clone(), self.applier(), self.keep.clone(), self.opened.clone());
        let words = self.composing.borrow().text.clone();
        self.pool
            .spawner()
            .spawn_local(async move {
                start(
                    &*daemon,
                    Starting { scarf: &ScarfId::parse("painter").unwrap(), garden: &ERRANDS, on: None, model: None },
                    words,
                    &mut apply,
                    &move |words| keep.unbounded_send(words).unwrap(),
                    &move |session| opened.borrow_mut().push(session),
                )
                .await
            })
            .unwrap();
        self.settle();
    }

    /// New pressed again: a fresh composer over the new agent's draft.
    fn presses_new(&mut self) {
        *self.composing.borrow_mut() = Composing::default();
        self.restore();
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
        let (drafts, of) = (self.ports.drafts.clone(), self.of.clone());
        self.pool.run_until(async move { drafts.read(&of).await }).unwrap()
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
fn steered_words_are_spoken_into_the_running_turn_once_and_leave_the_composer() {
    let mut app = App::new();
    app.types("Use the staging bank");

    app.presses_steer();

    assert_eq!(*app.daemon.steers.borrow(), vec!["Use the staging bank".to_owned()]);
    assert!(app.daemon.prompts.borrow().is_empty());
    assert_eq!(app.shown().text, "");
    assert_eq!(app.kept_draft(), "");
}

#[test]
fn a_refused_steer_keeps_the_words_and_says_why() {
    let mut app = App::new();
    *app.daemon.refuse.borrow_mut() = Some("the turn already ended".to_owned());
    app.types("Use the staging bank");

    app.presses_steer();

    assert_eq!(app.shown().text, "Use the staging bank");
    assert_eq!(app.shown().refused.as_deref(), Some("the turn already ended"));
    assert_eq!(app.kept_draft(), "Use the staging bank");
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
fn the_composer_mounts_on_the_contexts_the_app_provides_and_offers_steer_and_stop_while_its_agent_works() {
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
        let mut dom = VirtualDom::new_with_props(
            Composer,
            ComposerProps { said: Vec::new(), session: SessionId::parse(session).unwrap(), to: "Message them".to_owned() },
        );
        let data = dom.in_scope(ScopeId::ROOT, || Signal::new(tend_view::Data::fixture()));
        dom.provide_root_context(data);
        dom.provide_root_context(app.ports.clone());
        dom.rebuild_in_place();
        let root = dom.base_scope().root_node();
        let mut out = Vec::new();
        root.template.roots.iter().for_each(|at| texts(&dom, root, at, &mut out));
        out
    };
    let working = tend_view::Data::fixture().agents.into_iter().find(|agent| matches!(agent.state, WorkState::Working { .. })).unwrap();
    let idle = tend_view::Data::fixture().agents.into_iter().find(|agent| agent.state == WorkState::Idle).unwrap();

    assert_eq!(shown(working.session.as_str()), vec!["working", "Steer now", "Stop", "Send"]);
    assert_eq!(shown(idle.session.as_str()), vec!["Send"]);
    let stalled = tend_view::Data::fixture().agents.into_iter().find(|agent| matches!(agent.state, WorkState::Stalled { .. })).unwrap();
    assert_eq!(shown(stalled.session.as_str()), vec!["Steer now", "Stop", "Send"]);
}

#[test]
fn words_to_a_stalled_agent_go_into_its_silent_turn_where_a_queue_might_never_drain() {
    let of = |wanted: fn(&WorkState) -> bool| {
        let data = tend_view::Data::fixture();
        let session = data.agents.iter().find(|agent| wanted(&agent.state)).unwrap().session.clone();
        delivery_of(&data, &session)
    };

    assert_eq!(of(|state| matches!(state, WorkState::Stalled { .. })), SessionsPromptInputDelivery::Steer);
    assert_eq!(of(|state| matches!(state, WorkState::Working { .. })), SessionsPromptInputDelivery::Queue);
    assert_eq!(of(|state| *state == WorkState::Idle), SessionsPromptInputDelivery::Queue);
}

fn agent(id: &str) -> SessionId {
    SessionId::parse(id).unwrap()
}

// traces: A11 keep "A new-agent draft is finished once its first message is delivered: the agent's board opens and the draft clears in one step"
#[test]
fn a_new_agents_first_message_delivered_opens_its_board_and_clears_the_draft() {
    let mut app = App::new_agent(FakeWorld::new());
    app.types("Tidy the release notes");

    app.presses_start();

    assert_eq!(*app.daemon.starts.borrow(), vec!["Tidy the release notes".to_owned()]);
    assert_eq!(*app.opened.borrow(), vec![agent("s-agent-1")]);
    assert_eq!(app.shown(), Composing::default());
    assert_eq!(app.kept_draft(), "");
}

// traces: A11 keep "the next New press always starts a new agent; the draft never renders a started agent's conversation"
#[test]
fn the_next_new_press_starts_another_agent_from_an_empty_draft() {
    let mut app = App::new_agent(FakeWorld::new());
    app.types("First task");
    app.presses_start();

    app.presses_new();
    assert_eq!(app.shown().text, "");
    app.types("Second task");
    app.presses_start();

    assert_eq!(*app.daemon.starts.borrow(), vec!["First task".to_owned(), "Second task".to_owned()]);
    assert_eq!(*app.opened.borrow(), vec![agent("s-agent-1"), agent("s-agent-2")]);
    assert!(app.daemon.prompts.borrow().is_empty());
}

// traces: A11 keep "an unsent draft reopens with its words"
#[test]
fn an_unsent_new_agent_draft_reopens_with_its_words() {
    let mut first = App::new_agent(FakeWorld::new());
    first.types("Half a thought");

    let mut again = App::new_agent(first.world);
    again.restore();

    assert_eq!(again.shown().text, "Half a thought");
}

#[test]
fn a_refused_first_message_keeps_its_words_and_opens_no_board() {
    let mut app = App::new_agent(FakeWorld::new());
    app.types("Deploy the preview");
    *app.daemon.refuse.borrow_mut() = Some("no station takes new agents".to_owned());

    app.presses_start();

    assert!(app.opened.borrow().is_empty());
    assert_eq!(app.shown().text, "Deploy the preview");
    assert_eq!(app.shown().refused.as_deref(), Some("no station takes new agents"));
    assert_eq!(app.kept_draft(), "Deploy the preview");
}

#[test]
fn a_new_agents_draft_and_a_sessions_draft_are_kept_apart() {
    let mut drafting = App::new_agent(FakeWorld::new());
    drafting.types("For a new agent");

    let mut session = App::over(drafting.world);
    session.restore();

    assert_eq!(session.shown().text, "");
}

#[test]
fn a_model_on_offer_reads_as_its_program_and_id() {
    assert_eq!(
        OfferedModel::parse("pi: anthropic/claude-sonnet"),
        Some(OfferedModel { program: "pi".to_owned(), model: "anthropic/claude-sonnet".to_owned() })
    );
    assert_eq!(OfferedModel::parse("no separator"), None);
}
