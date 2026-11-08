//! Ogidoc on a Builder's own board, against a fake Ogidoc server and a bridge played by the test:
//! the plan is drawn for the Builder, the person's turn holds one ask, a waiting prompt reaches the
//! Builder as one message, its reply goes to the bridge once, and stopping withdraws the prompt.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};

use futures::FutureExt;
use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::wire::WorkState;
use tend_sdk::world::{Bytes, Exit, Files, HttpResponse, Method, Output, Script};
use tend_sdk::{Answer, Cx, Hand, MachineId, PageBody, RefusalKind, RosterEntry, SessionId, ThreadId, When};

const TOOLS: [&str; 10] = [
    "ogidoc.start",
    "ogidoc.stop",
    "ogidoc.sync",
    "ogidoc.reply",
    "ogidoc.hand",
    "ogidoc.undo",
    "ogidoc.finish",
    "ogidoc.choose",
    "ogidoc.settle",
    "ogidoc.comment",
];
const PORT: u16 = 4811;
const CHECKOUT: &str = "/work/greet";
/// The session's own Ogidoc home, with no `TMPDIR` in the bench's environment.
const HOME: &str = "/tmp/tend-ogidoc/s-quiet";

struct Bench {
    garden: Garden,
    cx: Cx,
    session: SessionId,
}

fn bench() -> Bench {
    bench_with(tool_ogidoc::toolset())
}

fn bench_with(toolset: tend_sdk::Toolset) -> Bench {
    let garden = Garden::new(vec![toolset], vec![fixture::scarf("builder", &TOOLS, Vec::new())]);
    let session = SessionId::parse("s-quiet").unwrap();
    garden.roster().put(RosterEntry {
        id: session.clone(),
        callsign: "quiet-heron".to_owned(),
        scarf: "builder".parse().unwrap(),
        garden: "billing".parse().unwrap(),
        host: MachineId::parse("mac").unwrap(),
        worktree: Some(PathBuf::from(CHECKOUT)),
        state: WorkState::Idle,
        parent: None,
    });
    block_on(garden.world().files.create_dir_all(Path::new(CHECKOUT))).unwrap();
    garden.world().env.set("PATH", "/usr/local/bin:/usr/bin:/bin");
    garden.world().env.set("ANTHROPIC_API_KEY", "sk-secret");
    let cx = garden.wear_as(&"builder".parse().unwrap(), Hand::Session(session.clone())).unwrap();
    Bench { garden, cx, session }
}

fn state(turn: u64, working: bool) -> Value {
    json!({
        "name": "greet",
        "planPath": "greet.plan",
        "turn": turn,
        "lines": [
            { "text": "serve GET /hello", "status": "built" },
            { "text": "greet in the visitor's <language>", "status": "stale" },
            { "text": "log every greeting", "kind": "proposal" }
        ],
        "boxes": [{ "name": "languages", "status": "stale", "lines": [{ "text": "en, es and pt", "status": "stale" }] }],
        "threads": [],
        "choices": [{ "id": "c1", "line": 1, "current": 0, "options": [["from Accept-Language"], [{ "text": "from a ?lang= query" }]] }],
        "last": { "summary": "Added the route", "commit": "1a2b3c4d5e", "error": null },
        "working": working,
        "activity": ["reading src/hello.ts"],
        "canUndo": true,
        "done": false,
        "finished": false
    })
}

fn url(path: &str) -> String {
    format!("http://127.0.0.1:{PORT}{path}")
}

fn answering(status: u16, body: &Value) -> Result<HttpResponse, tend_sdk::world::HttpFault> {
    Ok(HttpResponse { status, headers: Vec::new(), body: Bytes::from(body.to_string()) })
}

impl Bench {
    fn serves(&self, times: usize, body: &Value) {
        for _ in 0..times {
            self.garden.world().http.respond(Method::Get, url("/api/state"), answering(200, body));
        }
    }

    fn takes(&self, path: &str) {
        self.garden.world().http.respond(Method::Post, url(path), answering(200, &json!({ "ok": true })));
    }

    fn opens(&self) {
        let said = format!("Ogidoc session greet is open at http://127.0.0.1:{PORT}\n");
        let output = Output { exit: Exit::Code(0), stdout: Bytes::from(said), stderr: Bytes::new() };
        self.garden.world().processes.script("ogidoc", Script::Ends(output));
    }

    fn call(&self, tool: &str, input: Value) -> Answer {
        self.cx.call(&tool.parse().unwrap(), input).now_or_never().expect("a call against fakes answers at once")
    }

    fn started(&self) {
        self.opens();
        self.serves(1, &state(1, false));
        let answer = self.call("ogidoc.start", json!({}));
        assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    }

    fn turns(&self) -> PathBuf {
        PathBuf::from(HOME).join("turns")
    }

    /// The bridge's part: Ogidoc ran it with `prompt` on its input.
    fn prompts(&self, number: u32, prompt: &str) {
        let path = self.turns().join(format!("turn-{number}.prompt"));
        block_on(self.garden.world().files.write_atomic(&path, Bytes::from(prompt.to_owned()))).unwrap();
    }

    fn file(&self, name: &str) -> Option<String> {
        block_on(self.garden.world().files.read(&self.turns().join(name))).ok().map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
    }

    fn last_page(&self) -> String {
        let pages = self.garden.record().pages;
        let (by, region, page, body) = pages.last().expect("a page was drawn").clone();
        assert_eq!((by, region.as_str(), page.as_str()), (Hand::Session(self.session.clone()), "card", "ogidoc"));
        match body {
            PageBody::Html(html) => html,
            PageBody::Markdown(markdown) => panic!("the page is html, not {markdown}"),
        }
    }

    fn mails(&self) -> Vec<String> {
        self.garden.record().mails.into_iter().map(|mail| mail.body).collect()
    }
}

fn refused(answer: &Answer) -> (RefusalKind, String) {
    match answer {
        Answer::Refused(refusal) => (refusal.kind.clone(), refusal.why.clone()),
        other => panic!("expected a refusal, got {other:?}"),
    }
}

fn done_text(answer: &Answer) -> Value {
    match answer {
        Answer::Done(done) => Value::Object(done.fields().clone()),
        other => panic!("expected done, got {other:?}"),
    }
}

// traces: T19 keep "draws the plan on the caller's own board, as the caller"
// traces: T19 keep "Every word Ogidoc gives is escaped on the page"
#[test]
fn start_runs_ogidoc_in_the_checkout_with_the_bridge_and_draws_the_plan_on_the_builders_own_board() {
    let b = bench();

    b.started();

    let ran = b.garden.world().processes.ran();
    assert_eq!(ran.len(), 1, "{ran:?}");
    assert_eq!((ran[0].program.as_path(), ran[0].cwd.as_path()), (Path::new("ogidoc"), Path::new(CHECKOUT)));
    let script = format!("'{}'", tool_ogidoc::BRIDGE.replace('\'', r"'\''"));
    let bridge = format!("sh -c {script} ogidoc-bridge '{HOME}/turns'");
    assert_eq!(ran[0].args, ["--detach", "--port", "0", "--agent-cmd", bridge.as_str()]);
    assert!(ran[0].env.contains(&("PATH".to_owned(), "/usr/local/bin:/usr/bin:/bin".to_owned())), "{:?}", ran[0].env);
    assert!(!ran[0].env.iter().any(|(key, value)| key.contains("API_KEY") || value.contains("sk-secret")), "no key reaches Ogidoc: {:?}", ran[0].env);
    assert_eq!(b.file("../bridge.sh"), None, "the bridge is never a file the Builder could rewrite");
    let in_checkout = block_on(b.garden.world().files.list(Path::new(CHECKOUT))).unwrap_or_default();
    assert!(in_checkout.iter().all(|path| !path.to_string_lossy().contains("tend-ogidoc")), "the turns live outside the Builder's checkout: {in_checkout:?}");
    let page = b.last_page();
    assert!(page.contains("Your turn · turn 1"), "{page}");
    assert!(page.contains(r#"id="line-1">greet in the visitor's &lt;language&gt;</span>"#), "{page}");
    assert!(page.contains(">to build<") && page.contains(">built<") && page.contains(">proposed<"), "{page}");
    assert!(page.contains("<b>▸ from Accept-Language</b> · from a ?lang= query"), "{page}");
    assert!(page.contains(r#"id="box-0-0">en, es and pt"#), "{page}");
    assert!(page.contains("Last turn: commit 1a2b3c4 · Added the route"), "{page}");
    let monitors = b.garden.record().monitors;
    assert!(matches!(&monitors[..], [(_, spec)] if matches!(&spec.when, When::Check { tool, .. } if tool.as_str() == "ogidoc.sync")), "{monitors:?}");
}

// traces: T19 keep "a new plan never overwrites one in the checkout"
#[test]
fn a_new_plan_is_written_into_the_checkout_and_never_over_one_already_there() {
    let b = bench();
    b.opens();
    b.serves(1, &state(1, false));

    let answer = b.call("ogidoc.start", json!({ "name": "greet", "plan": "serve GET /hello" }));

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    let written = block_on(b.garden.world().files.read(Path::new("/work/greet/greet.plan"))).unwrap();
    assert_eq!(&written[..], b"serve GET /hello\n");
    assert_eq!(b.garden.world().processes.ran()[0].args[0], "greet");
    assert!(matches!(b.call("ogidoc.stop", json!({})), Answer::Done(_)));
    let over = b.call("ogidoc.start", json!({ "name": "greet", "plan": "something else" }));
    assert!(refused(&over).1.contains("already in your checkout"), "{over:?}");
}

// traces: T19 keep "The person's turn holds one ask, withdrawn once the Builder's turn starts"
#[test]
fn the_persons_turn_holds_one_ask_and_the_builders_turn_none() {
    let b = bench();
    b.started();

    let asks = b.garden.record().asks;
    assert_eq!(asks.len(), 1, "{asks:?}");
    assert_eq!(asks[0].questions[0].question, "Hand the turn to quiet-heron?");
    b.serves(1, &state(1, false));
    b.call("ogidoc.sync", json!({}));
    assert_eq!(b.garden.record().asks.len(), 1, "a second check raises no second ask");

    b.serves(1, &state(1, true));
    b.call("ogidoc.sync", json!({}));

    let withdrawn = b.garden.record().withdrawals;
    assert_eq!(withdrawn.len(), 1, "{withdrawn:?}");
    assert_eq!(withdrawn[0].0, asks[0].id);
    assert!(b.last_page().contains("quiet-heron is taking turn 1"));
}

// traces: T19 test "A waiting prompt reaches the Builder once, as one message"
#[test]
fn a_waiting_prompt_reaches_the_builder_once_as_one_message() {
    let b = bench();
    b.started();
    b.prompts(1, "Take turn 1 of greet. Reply with what you did.");

    b.serves(2, &state(1, true));
    b.call("ogidoc.sync", json!({}));
    b.call("ogidoc.sync", json!({}));

    let mails = b.mails();
    assert_eq!(mails.len(), 1, "{mails:?}");
    assert!(mails[0].starts_with("Take turn 1 of greet. Reply with what you did."), "{}", mails[0]);
    assert!(mails[0].contains("`ogidoc.reply`"), "{}", mails[0]);
    assert_eq!(b.garden.record().mails[0].to, b.session);
}

#[test]
fn handing_over_posts_the_pass_withdraws_the_ask_and_answers_the_prompt_so_none_is_mailed() {
    let b = bench();
    b.started();
    b.serves(1, &state(1, false));
    b.takes("/api/pass");
    b.prompts(1, "Take turn 1.");

    let answer = b.call("ogidoc.hand", json!({}));

    assert!(done_text(&answer)["prompt"].as_str().unwrap().starts_with("Take turn 1."), "{answer:?}");
    assert_eq!(b.garden.record().withdrawals.len(), 1);
    let sent = b.garden.world().http.sent();
    assert!(
        sent.iter().any(|request| request.url.ends_with("/api/pass") && request.headers.contains(&("content-type".to_owned(), "application/json".to_owned())))
    );
    b.serves(1, &state(1, true));
    b.call("ogidoc.sync", json!({}));
    assert!(b.mails().is_empty(), "the prompt went with the hand-over: {:?}", b.mails());
}

#[test]
fn handing_over_while_the_builders_turn_runs_is_refused_in_words() {
    let b = bench();
    b.started();
    b.serves(1, &state(1, true));
    b.garden.world().http.respond(Method::Post, url("/api/pass"), answering(409, &json!({ "error": "It's already the agent's turn." })));

    let answer = b.call("ogidoc.hand", json!({}));

    assert!(refused(&answer).1.contains("already runs"), "{answer:?}");
}

// traces: T19 test "its reply goes to the bridge once and a second reply is refused"
#[test]
fn the_reply_goes_to_the_bridge_once_and_a_second_is_refused() {
    let b = bench();
    b.started();
    b.prompts(1, "Take turn 1.");

    let first = b.call("ogidoc.reply", json!({ "reply": "Built the route." }));
    let second = b.call("ogidoc.reply", json!({ "reply": "Built it again." }));

    assert!(matches!(first, Answer::Done(_)), "{first:?}");
    assert_eq!(b.file("turn-1.reply").as_deref(), Some("Built the route."));
    assert!(refused(&second).1.contains("already has your reply"), "{second:?}");
    assert_eq!(b.file("turn-1.reply").as_deref(), Some("Built the route."));
}

#[test]
fn an_empty_reply_or_one_with_no_prompt_waiting_is_refused() {
    let b = bench();
    b.started();

    assert!(refused(&b.call("ogidoc.reply", json!({ "reply": "x" }))).1.contains("No Ogidoc prompt"));
    b.prompts(1, "Take turn 1.");
    assert!(refused(&b.call("ogidoc.reply", json!({ "reply": "  " }))).1.contains("cannot be empty"));
}

// traces: T19 keep "Stopping withdraws a waiting prompt and stops the server"
#[test]
fn stopping_withdraws_the_waiting_prompt_stops_the_server_and_a_late_reply_is_refused() {
    let b = bench();
    b.started();
    b.prompts(1, "Take turn 1.");
    let stopped = Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() };
    b.garden.world().processes.script_args("ogidoc", ["stop"], Script::Ends(stopped));

    let answer = b.call("ogidoc.stop", json!({}));

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_eq!(b.file("turn-1.withdrawn").as_deref(), Some(""));
    let ran = b.garden.world().processes.ran();
    assert_eq!(ran.last().map(|command| command.args.clone()), Some(vec!["stop".to_owned(), "greet".to_owned()]));
    assert!(b.last_page().contains("Ogidoc stopped"), "{}", b.last_page());
    let late = b.call("ogidoc.reply", json!({ "reply": "Built it." }));
    assert_eq!(refused(&late).0, RefusalKind::Gone, "{late:?}");
    assert!(b.file("turn-1.reply").is_none());
}

// traces: T19 keep "When the Builder's session leaves the roster, Tend stops its server"
#[test]
fn a_builder_that_leaves_the_roster_has_its_server_stopped_its_prompt_withdrawn_and_its_binding_forgotten() {
    let b = bench();
    b.started();
    b.prompts(1, "Take turn 1.");
    let stopped = Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() };
    b.garden.world().processes.script_args("ogidoc", ["stop"], Script::Ends(stopped));

    block_on(b.garden.leave(&b.session));

    let ran = b.garden.world().processes.ran();
    let stops: Vec<_> = ran.iter().filter(|command| command.args.first().map(String::as_str) == Some("stop")).collect();
    assert_eq!(stops.len(), 1, "{ran:?}");
    assert_eq!(stops[0].args, vec!["stop".to_owned(), "greet".to_owned()]);
    assert_eq!(b.file("turn-1.withdrawn").as_deref(), Some(""));
    let other = b.garden.wear_as(&"builder".parse().unwrap(), Hand::Session(b.session.clone())).unwrap();
    let again = other.call(&"ogidoc.sync".parse().unwrap(), json!({})).now_or_never().unwrap();
    assert_eq!(done_text(&again)["standing"], json!("none"), "the session's binding was kept: {again:?}");
}

// traces: T19 keep "When the Builder's session leaves the roster, Tend stops its server"
#[test]
fn a_builder_that_leaves_with_its_server_already_stopped_runs_nothing() {
    let b = bench();
    b.started();
    let stopped = Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() };
    b.garden.world().processes.script_args("ogidoc", ["stop"], Script::Ends(stopped));
    assert!(matches!(b.call("ogidoc.stop", json!({})), Answer::Done(_)));
    let before = b.garden.world().processes.ran().len();

    block_on(b.garden.leave(&b.session));

    assert_eq!(b.garden.world().processes.ran().len(), before, "a stopped server was stopped again");
}

#[test]
fn a_server_that_stops_answering_reads_stopped_after_a_few_checks_and_the_page_says_so() {
    let b = bench();
    b.started();

    let mut standing = Vec::new();
    for _ in 0..tool_ogidoc::DOWN_AFTER {
        standing.push(done_text(&b.call("ogidoc.sync", json!({})))["standing"].clone());
    }

    assert_eq!(standing.first(), Some(&json!("running")));
    assert_eq!(standing.last(), Some(&json!("stopped")), "{standing:?}");
    let page = b.last_page();
    assert!(page.contains("Ogidoc stopped") && page.contains("Its server stopped answering."), "{page}");
}

#[test]
fn a_comment_opens_an_ogidoc_thread_on_its_line_and_the_builders_answers_come_back_on_it() {
    let b = bench();
    b.started();
    let mut opened = state(1, false);
    opened["threads"] = json!([{ "id": "t1", "line": 1, "resolved": false, "messages": [{ "by": "h", "text": "Keep English as the fallback." }] }]);
    b.serves(1, &state(1, false));
    b.takes("/api/comment");
    b.serves(1, &opened);

    let answer = b.call("ogidoc.comment", json!({ "thread": "th-9", "element": "#line-1", "body": "Keep English as the fallback." }));

    assert_eq!(done_text(&answer)["opened"], json!("t1"), "{answer:?}");
    let posted = b.garden.world().http.sent().into_iter().find(|request| request.url.ends_with("/api/comment")).unwrap();
    assert_eq!(serde_json::from_slice::<Value>(&posted.body).unwrap(), json!({ "line": 1, "text": "Keep English as the fallback." }));
    let mut answered = opened.clone();
    answered["threads"][0]["messages"] =
        json!([{ "by": "h", "text": "Keep English as the fallback." }, { "by": "a", "text": "Yes: English when none match." }]);
    answered["threads"][0]["resolved"] = json!(true);
    b.serves(2, &answered);
    b.call("ogidoc.sync", json!({}));
    b.call("ogidoc.sync", json!({}));
    let thread = ThreadId::parse("th-9").unwrap();
    let comments = b.garden.record().comments;
    assert_eq!(
        comments,
        vec![
            (Hand::Session(b.session.clone()), thread.clone(), Some("Yes: English when none match.".to_owned())),
            (Hand::Session(b.session.clone()), thread, None),
        ]
    );
}

#[test]
fn a_comment_on_a_line_of_a_box_is_named_in_its_words() {
    let b = bench();
    b.started();
    let mut opened = state(1, false);
    opened["threads"] = json!([{ "id": "t2", "line": 0, "messages": [{ "by": "h", "text": "On languages line 1: Add French." }] }]);
    b.serves(1, &state(1, false));
    b.takes("/api/comment");
    b.serves(1, &opened);

    let answer = b.call("ogidoc.comment", json!({ "thread": "th-2", "element": "#box-0-0", "body": "Add French." }));

    assert_eq!(done_text(&answer)["opened"], json!("t2"), "{answer:?}");
}

#[test]
fn the_persons_other_moves_post_what_ogidoc_takes_and_its_refusals_come_back_in_words() {
    let b = bench();
    b.started();
    for path in ["/api/undo", "/api/choose", "/api/settle"] {
        b.takes(path);
    }
    b.serves(7, &state(1, false));
    b.garden.world().http.respond(Method::Post, url("/api/finish"), answering(400, &json!({ "error": "line 2 is not built yet" })));

    assert!(matches!(b.call("ogidoc.undo", json!({})), Answer::Done(_)));
    assert!(matches!(b.call("ogidoc.choose", json!({ "choice": "c1", "option": 2 })), Answer::Done(_)));
    assert!(matches!(b.call("ogidoc.settle", json!({ "choice": "c1" })), Answer::Done(_)));
    let finish = b.call("ogidoc.finish", json!({}));

    assert!(refused(&finish).1.contains("line 2 is not built yet"), "{finish:?}");
    let chose = b.garden.world().http.sent().into_iter().find(|request| request.url.ends_with("/api/choose")).unwrap();
    assert_eq!(serde_json::from_slice::<Value>(&chose.body).unwrap(), json!({ "choice": "c1", "option": 1 }));
    assert_eq!(refused(&b.call("ogidoc.choose", json!({ "choice": "c1", "option": 0 }))).0, RefusalKind::Invalid);
}

// traces: T19 keep "Only a session calls the Ogidoc tools, and only for its own Ogidoc session"
#[test]
fn only_a_session_calls_ogidoc_for_itself() {
    let b = bench();
    let person = b.garden.wear_as(&"builder".parse().unwrap(), Hand::Person).unwrap();

    let answer = person.call(&"ogidoc.start".parse().unwrap(), json!({})).now_or_never().unwrap();

    assert_eq!(refused(&answer).0, RefusalKind::Denied);
    assert!(b.garden.world().processes.ran().is_empty());
}

#[test]
fn a_name_that_is_not_a_plain_name_is_refused_before_anything_is_written_or_run() {
    let b = bench();
    b.opens();

    for name in ["../escape", "/etc/x", ".hidden", "a b", "-flag"] {
        let answer = b.call("ogidoc.start", json!({ "name": name, "plan": "x" }));
        assert_eq!(refused(&answer).0, RefusalKind::Invalid, "{name}: {answer:?}");
    }

    assert!(b.garden.world().processes.ran().is_empty());
    assert!(block_on(b.garden.world().files.read(Path::new("/work/escape.plan"))).is_err());
}

// traces: T19 keep "a prompt is read only when it is a plain file in the turns folder"
#[test]
fn a_prompt_that_is_a_link_is_never_read_or_handed_over() {
    let b = bench();
    b.started();
    block_on(b.garden.world().files.write_atomic(Path::new("/secret/key"), Bytes::from_static(b"sk-secret"))).unwrap();
    b.garden.world().files.symlink(Path::new("/secret/key"), b.turns().join("turn-1.prompt")).unwrap();

    b.serves(1, &state(1, true));
    let synced = b.call("ogidoc.sync", json!({}));
    let replied = b.call("ogidoc.reply", json!({ "reply": "x" }));

    assert!(matches!(synced, Answer::Refused(_)), "{synced:?}");
    assert!(matches!(replied, Answer::Refused(_)), "{replied:?}");
    assert!(!b.mails().iter().any(|mail| mail.contains("sk-secret")), "{:?}", b.mails());
}

// traces: T19 keep "Its git reads no system or global config, runs no hook, fsmonitor or signing"
#[test]
fn ogidoc_runs_git_with_no_hook_global_config_or_home_of_the_daemons() {
    let b = bench();
    b.started();
    let env = b.garden.world().processes.ran()[0].env.clone();
    let repo = tempfile::tempdir().unwrap();
    let git = |args: &[&str]| std::process::Command::new("git").args(args).current_dir(repo.path()).env_clear().envs(env.iter().cloned()).output().unwrap();
    assert!(git(&["init", "-q"]).status.success());
    let hook = repo.path().join(".git/hooks/pre-commit");
    std::fs::write(&hook, format!("#!/bin/sh\ntouch '{}'\n", repo.path().join("ran").display())).unwrap();
    assert!(std::process::Command::new("chmod").arg("+x").arg(&hook).status().unwrap().success());
    std::fs::write(repo.path().join(".git/config"), "[core]\n\thooksPath = .git/hooks\n").unwrap();

    let committed = git(&["commit", "-q", "--allow-empty", "-m", "turn 1"]);

    assert!(committed.status.success(), "{}", String::from_utf8_lossy(&committed.stderr));
    assert!(!repo.path().join("ran").exists(), "the checkout's hook ran");
    let home = env.iter().find(|(key, _)| key == "HOME").map(|(_, home)| home.clone()).unwrap();
    assert!(home.contains("tend-ogidoc") && home.contains("s-quiet"), "{home}");
    assert!(env.contains(&("GIT_CONFIG_GLOBAL".to_owned(), "/dev/null".to_owned())), "{env:?}");
}

#[test]
fn ogidocs_commits_carry_the_name_and_email_it_was_given_else_its_own() {
    let committer = |toolset: tend_sdk::Toolset| {
        let b = bench_with(toolset);
        b.started();
        let env = b.garden.world().processes.ran()[0].env.clone();
        let repo = tempfile::tempdir().unwrap();
        let git = |args: &[&str]| std::process::Command::new("git").args(args).current_dir(repo.path()).env_clear().envs(env.iter().cloned()).output().unwrap();
        assert!(git(&["init", "-q"]).status.success());
        assert!(git(&["commit", "-q", "--allow-empty", "-m", "turn 1"]).status.success());
        String::from_utf8(git(&["log", "-1", "--format=%an <%ae> / %cn <%ce>"]).stdout).unwrap().trim().to_owned()
    };
    let person = tool_ogidoc::Author { name: "Ada Lovelace".to_owned(), email: "ada@example.test".to_owned() };

    assert_eq!(committer(tool_ogidoc::toolset_by(person)), "Ada Lovelace <ada@example.test> / Ada Lovelace <ada@example.test>");
    assert_eq!(committer(tool_ogidoc::toolset()), "Ogidoc <ogidoc@tend.invalid> / Ogidoc <ogidoc@tend.invalid>");
}

#[test]
fn a_turns_folder_that_is_a_link_is_refused_so_no_session_reaches_anothers_turns() {
    let b = bench();
    block_on(b.garden.world().files.create_dir_all(Path::new("/tmp/tend-ogidoc/s-other/turns"))).unwrap();
    block_on(b.garden.world().files.create_dir_all(Path::new(HOME))).unwrap();
    b.garden.world().files.symlink(Path::new("/tmp/tend-ogidoc/s-other/turns"), Path::new(HOME).join("turns")).unwrap();
    b.opens();

    let answer = b.call("ogidoc.start", json!({}));

    assert!(refused(&answer).1.contains("link"), "{answer:?}");
    assert!(b.garden.world().processes.ran().is_empty());
}

#[test]
fn a_server_answering_for_another_session_is_never_followed_or_moved() {
    let b = bench();
    b.started();
    let mut other = state(1, false);
    other["name"] = json!("someone-elses");
    b.serves(2, &other);
    b.takes("/api/undo");
    let drawn = b.garden.record().pages.len();

    let standing = done_text(&b.call("ogidoc.sync", json!({})))["standing"].clone();
    let undo = b.call("ogidoc.undo", json!({}));

    assert_eq!(standing, json!("running"), "a stranger's answer counts as no answer");
    assert_eq!(b.garden.record().pages.len(), drawn);
    assert_eq!(refused(&undo).0, RefusalKind::Unreachable, "{undo:?}");
    assert!(!b.garden.world().http.sent().iter().any(|request| request.url.ends_with("/api/undo")));
}

// traces: T19 keep "a second start while one runs is refused"
#[test]
fn a_second_start_while_one_runs_is_refused_and_a_checkout_less_session_starts_none() {
    let b = bench();
    b.started();
    assert!(refused(&b.call("ogidoc.start", json!({}))).1.contains("already runs greet"));

    let other = SessionId::parse("s-other").unwrap();
    b.garden.roster().put(RosterEntry {
        id: other.clone(),
        callsign: "calm-otter".to_owned(),
        scarf: "builder".parse().unwrap(),
        garden: "billing".parse().unwrap(),
        host: MachineId::parse("mac").unwrap(),
        worktree: None,
        state: WorkState::Idle,
        parent: None,
    });
    let cx = b.garden.wear_as(&"builder".parse().unwrap(), Hand::Session(other)).unwrap();
    let answer = cx.call(&"ogidoc.start".parse().unwrap(), json!({})).now_or_never().unwrap();
    assert!(refused(&answer).1.contains("you hold none"), "{answer:?}");
}

#[test]
fn an_unchanged_state_draws_nothing_again() {
    let b = bench();
    b.started();
    let drawn = b.garden.record().pages.len();

    b.serves(2, &state(1, false));
    b.call("ogidoc.sync", json!({}));
    b.call("ogidoc.sync", json!({}));

    assert_eq!(b.garden.record().pages.len(), drawn);
}

#[test]
fn a_missing_ogidoc_command_is_refused_with_how_to_install_it() {
    let b = bench();
    let gone = Output { exit: Exit::NotStarted("ogidoc: not found".to_owned()), stdout: Bytes::new(), stderr: Bytes::new() };
    b.garden.world().processes.script("ogidoc", Script::Ends(gone));

    let answer = b.call("ogidoc.start", json!({}));

    let (kind, why) = refused(&answer);
    assert_eq!(kind, RefusalKind::Unreachable);
    assert!(why.contains("npm install -g ogidoc"), "{why}");
}
