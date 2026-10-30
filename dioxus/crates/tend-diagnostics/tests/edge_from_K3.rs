//! What A8's health region (K3) needs from D7: the running build, the log groups as rows,
//! the kept reports and the notices that hold.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use tend_diagnostics::{BuildInfo, Call, CallAnswer, Cpu, Diagnostics, Filed, Filer, LogEntry, LogGroup, LogKind, Notice, Notified, RefusedAs, Report, Work};
use tend_wire::next::{Refusal, RefusalKind};
use tend_world::{Clock, CommitId, FakeWorld, World};

struct NoCpu;

impl Cpu for NoCpu {
    fn used(&self) -> Duration {
        Duration::ZERO
    }
}

fn commit(n: u8) -> CommitId {
    CommitId::parse(&format!("{n:x}").repeat(40)).unwrap()
}

fn dir() -> PathBuf {
    PathBuf::from("/data/diagnostics")
}

async fn open(f: &FakeWorld) -> Diagnostics {
    Diagnostics::open(dir(), f.world.clone(), Arc::new(NoCpu), BuildInfo::new(commit(1), [commit(2)])).await.unwrap()
}

async fn settle() {
    for _ in 0..32 {
        tokio::task::yield_now().await;
    }
}

fn rows<'a>(groups: &'a [LogGroup], subject: &str) -> Vec<&'a LogGroup> {
    groups.iter().filter(|g| g.subject == subject).collect()
}

fn report(title: &str, quoted: &str) -> Report {
    Report {
        by: Filer::Tend,
        title: title.to_owned(),
        tried: "send mail".to_owned(),
        happened: format!("it answered {quoted}"),
        expected: "delivered".to_owned(),
        evidence: vec![quoted.to_owned()],
        calls: vec![Call { procedure: "mail.send".to_owned(), answer: CallAnswer::Failed(quoted.to_owned()) }],
    }
}

#[tokio::test]
async fn health_shows_the_running_build_and_whether_a_landed_commit_is_in_it() {
    let f = World::fake();
    let d = open(&f).await;

    assert_eq!(d.build().head(), &commit(1));
    assert!(d.build().contains(&commit(1)));
    assert!(d.build().contains(&commit(2)));
    assert!(!d.build().contains(&commit(3)));
}

#[tokio::test]
async fn health_shows_one_row_per_kind_reason_and_subject_with_its_count_and_times() {
    let f = World::fake();
    let d = open(&f).await;
    let first = f.clock.wall();

    for n in 0..3 {
        d.log(LogEntry { kind: LogKind::Fault, reason: "mail.deliver", subject: "s-quiet-heron".to_owned(), words: format!("try {n} failed") });
        f.clock.advance(Duration::from_secs(30));
    }
    let last = f.clock.wall();
    d.log(LogEntry { kind: LogKind::Fault, reason: "mail.deliver", subject: "s-quiet-heron".to_owned(), words: "try 3 failed".to_owned() });
    d.log(LogEntry { kind: LogKind::Fault, reason: "mail.deliver", subject: "s-loud-crane".to_owned(), words: "once".to_owned() });

    let groups = d.groups();
    let heron = rows(&groups, "s-quiet-heron");
    assert_eq!(heron.len(), 1);
    assert_eq!(heron[0].kind, LogKind::Fault);
    assert_eq!(heron[0].reason, "mail.deliver");
    assert_eq!(heron[0].count, 4);
    assert_eq!(heron[0].first, first);
    assert_eq!(heron[0].last, last);
    assert_eq!(heron[0].words, "try 3 failed");
    assert_eq!(rows(&groups, "s-loud-crane").len(), 1);
}

#[tokio::test]
async fn a_refusal_is_its_own_row_keyed_by_type_never_by_words_and_never_a_fault() {
    let f = World::fake();
    let d = open(&f).await;

    for why in ["session s-1 is gone", "fatal: exit 128", "gone since 10:02"] {
        d.log(LogEntry::refused("mail.send", "s-quiet-heron", &Refusal { kind: RefusalKind::Gone, why: why.to_owned() }));
    }
    d.log(LogEntry::refused("mail.send", "s-quiet-heron", &Refusal { kind: RefusalKind::Denied, why: "no grant".to_owned() }));

    let groups = d.groups();
    let heron = rows(&groups, "s-quiet-heron");
    assert_eq!(heron.len(), 2);
    let gone = heron.iter().find(|g| g.kind == LogKind::Refused(RefusedAs::Gone)).unwrap();
    assert_eq!(gone.count, 3);
    assert!(heron.iter().any(|g| g.kind == LogKind::Refused(RefusedAs::Denied)));
    assert!(heron.iter().all(|g| g.kind != LogKind::Fault));
}

#[tokio::test]
async fn health_lists_kept_reports_across_a_restart_folding_only_the_same_failure() {
    let f = World::fake();
    let d = open(&f).await;

    let a = d.file(report("mail fails", "fatal: exit 128")).await.unwrap();
    let b = d.file(report("mail broken again", "fatal: exit 128")).await.unwrap();
    let c = d.file(report("mail fails", "refused: no grant")).await.unwrap();
    let Filed::Opened { number } = a else { panic!("first filing opens a report: {a:?}") };
    assert_eq!(b, Filed::Joined { number, count: 2 });
    assert!(matches!(c, Filed::Opened { number: other } if other != number));
    drop(d);

    let d = open(&f).await;
    let kept = d.reports();
    assert_eq!(kept.len(), 2);
    let joined = kept.iter().find(|k| k.number == number).unwrap();
    assert_eq!(joined.title, "mail fails");
    assert_eq!(joined.count, 2);
    assert_eq!(joined.build, commit(1).as_str());
}

#[tokio::test]
async fn a_notice_shows_once_while_it_holds_and_leaves_when_it_clears() {
    let f = World::fake();
    let d = open(&f).await;
    let mut notices = d.notices();
    notices.borrow_and_update();

    let holds = || Notice::Holds { subject: "devbox".to_owned(), reason: "link.down", words: "no answer for 3 minutes".to_owned() };
    assert_eq!(d.notify(holds()), Notified::Raised);
    assert!(notices.has_changed().unwrap());
    let shown = notices.borrow_and_update().clone();
    assert_eq!(shown.len(), 1);
    assert_eq!(shown[0].subject, "devbox");
    assert_eq!(shown[0].reason, "link.down");

    assert_eq!(d.notify(holds()), Notified::AlreadyRaised);
    assert!(!notices.has_changed().unwrap());

    assert_eq!(d.notify(Notice::Cleared { subject: "devbox".to_owned(), reason: "link.down" }), Notified::Cleared);
    assert!(notices.borrow_and_update().is_empty());
    assert_eq!(d.notify(Notice::Cleared { subject: "devbox".to_owned(), reason: "link.down" }), Notified::NotRaised);
    assert!(!notices.has_changed().unwrap());
}

#[tokio::test]
async fn a_late_beat_shows_as_a_stall_row_naming_the_call_in_flight() {
    let f = World::fake();
    let d = open(&f).await;
    tokio::spawn(d.clone().watch());
    settle().await;

    let running = d.begin(Work::call("sessions.prompt", "s-quiet-heron"));
    f.clock.advance(Duration::from_millis(2_500));
    settle().await;
    drop(running);

    let stall = d.groups().into_iter().find(|g| g.kind == LogKind::Stall).expect("a stall row");
    assert!(stall.words.contains("sessions.prompt"), "{}", stall.words);
}

struct HeldCpu(std::sync::Mutex<Duration>);

impl Cpu for HeldCpu {
    fn used(&self) -> Duration {
        *self.0.lock().unwrap()
    }
}

fn busy_rows(d: &Diagnostics) -> Vec<LogGroup> {
    d.groups().into_iter().filter(|g| g.kind == LogKind::Busy).collect()
}

#[tokio::test]
async fn a_busy_minute_shows_as_one_executor_row_naming_the_work_and_a_quiet_minute_adds_none() {
    let f = World::fake();
    let cpu = Arc::new(HeldCpu(std::sync::Mutex::new(Duration::ZERO)));
    let d = Diagnostics::open(dir(), f.world.clone(), cpu.clone(), BuildInfo::new(commit(1), [commit(2)])).await.unwrap();
    tokio::spawn(d.clone().watch());
    settle().await;

    for _ in 0..60 {
        drop(d.begin(Work::call("sessions.prompt", "s-quiet-heron")));
        *cpu.0.lock().unwrap() += Duration::from_millis(900);
        f.clock.advance(Duration::from_secs(1));
        settle().await;
    }
    let busy = busy_rows(&d);
    assert_eq!(busy.len(), 1, "{busy:?}");
    assert_eq!(busy[0].subject, "executor");
    assert_eq!(busy[0].count, 1);
    assert!(busy[0].words.contains("sessions.prompt"), "{}", busy[0].words);

    for _ in 0..60 {
        f.clock.advance(Duration::from_secs(1));
        settle().await;
    }
    let after = busy_rows(&d);
    assert_eq!(after.len(), 1);
    assert_eq!(after[0].count, 1);
}
