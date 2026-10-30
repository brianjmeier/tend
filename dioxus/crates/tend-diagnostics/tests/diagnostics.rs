#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tend_diagnostics::{BuildInfo, Call, CallAnswer, Cpu, Diagnostics, Filed, Filer, LogEntry, LogGroup, LogKind, Notice, Notified, RefusedAs, Report, Work};
use tend_wire::next::{MachineFault, MachineReason, Refusal, RefusalKind, SessionId};
use tend_world::{Clock, CommitId, FakeWorld, Files, World};

#[derive(Default)]
struct FakeCpu(Mutex<Duration>);

impl FakeCpu {
    fn spend(&self, d: Duration) {
        *self.0.lock().unwrap() += d;
    }
}

impl Cpu for FakeCpu {
    fn used(&self) -> Duration {
        *self.0.lock().unwrap()
    }
}

fn commit(n: u8) -> CommitId {
    CommitId::parse(&format!("{n:x}").repeat(40)).unwrap()
}

fn reports_dir() -> PathBuf {
    PathBuf::from("/data/reports")
}

async fn open(f: &FakeWorld, cpu: Arc<FakeCpu>) -> Diagnostics {
    Diagnostics::open(reports_dir(), f.world.clone(), cpu, BuildInfo::new(commit(1), [commit(2), commit(3)])).await.unwrap()
}

/// Lets every task the clock just woke run to its next wait.
async fn settle() {
    for _ in 0..16 {
        tokio::task::yield_now().await;
    }
}

fn group(d: &Diagnostics, kind: LogKind) -> Option<LogGroup> {
    d.groups().into_iter().find(|g| g.kind == kind)
}

fn fault(subject: &str, words: &str) -> LogEntry {
    LogEntry { kind: LogKind::Fault, reason: "mail.deliver", subject: subject.to_owned(), words: words.to_owned() }
}

#[tokio::test]
async fn a_log_group_counts_its_subject_with_first_and_last_seen() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;
    let first = f.clock.wall();

    d.log(fault("s-quiet-heron", "the turn ended"));
    f.clock.advance(Duration::from_secs(90));
    d.log(fault("s-quiet-heron", "the turn ended again"));
    d.log(fault("s-bold-finch", "the turn ended"));

    let groups = d.groups();
    let heron = groups.iter().find(|g| g.subject == "s-quiet-heron").unwrap();
    assert_eq!((heron.count, heron.first, heron.last), (2, first, f.clock.wall()));
    assert_eq!(heron.words, "the turn ended again");
    assert_eq!(groups.iter().find(|g| g.subject == "s-bold-finch").unwrap().count, 1);
    assert_eq!(groups.len(), 2);
}

// traces: D7 not "KI-10: classifying by error class and text"
#[tokio::test]
async fn a_refusal_is_grouped_by_its_type_never_by_its_words() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;
    let gone = Refusal { kind: RefusalKind::Gone, why: "fatal: exit 128; actions.mail.send threw".to_owned() };

    d.log(LogEntry::refused("mail.send", "s-gone", &gone));
    d.log(fault("s-quiet-heron", "fatal: 7 a1b2c3d4e5f6 at 2026-01-05T09:00:00Z"));
    d.log(fault("s-quiet-heron", "stalled for 12 s"));

    let refused = group(&d, LogKind::Refused(RefusedAs::Gone)).unwrap();
    assert_eq!((refused.reason, refused.subject.as_str(), refused.count), ("mail.send", "s-gone", 1));
    let faults: Vec<LogGroup> = d.groups().into_iter().filter(|g| g.kind == LogKind::Fault).collect();
    assert_eq!(faults.len(), 1);
    assert_eq!(faults[0].count, 2);
    assert!(group(&d, LogKind::Stall).is_none());
}

// traces: D7 not "KI-10: classifying by error class and text"
#[tokio::test]
async fn a_machine_refusal_is_one_group_whatever_its_words_or_wait() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;
    let machine = |why: &str, waited: u64| {
        let fault = MachineFault {
            id: "devbox".to_owned(),
            procedure: "sessions.prompt".to_owned(),
            reason: MachineReason::Refused { why: why.to_owned() },
            waited: Duration::from_millis(waited),
        };
        Refusal { kind: RefusalKind::Machine(fault), why: format!("devbox refused: {why}") }
    };

    d.log(LogEntry::refused("sessions.prompt", "s-quiet-heron", &machine("disk full at 09:00", 40)));
    d.log(LogEntry::refused("sessions.prompt", "s-quiet-heron", &machine("disk full at 09:01", 1200)));

    assert_eq!(group(&d, LogKind::Refused(RefusedAs::Machine)).unwrap().count, 2);
    assert_eq!(d.groups().len(), 1);
}

// traces: D7 keep "a beat more than 1 s late logs how long, naming the calls and rule runs in flight"
#[tokio::test]
async fn a_beat_more_than_a_second_late_logs_how_long_naming_the_work_in_flight() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;
    tokio::spawn(d.clone().watch());
    settle().await;

    let _call = d.begin(Work::call("sessions.prompt", "s-quiet-heron"));
    drop(d.begin(Work::rule("tidy", "g-home")));
    f.clock.advance(Duration::from_millis(3_000));
    settle().await;

    let stall = group(&d, LogKind::Stall).expect("a stall was logged");
    assert!(stall.words.contains("2750 ms"), "{}", stall.words);
    assert!(stall.words.contains("sessions.prompt (by s-quiet-heron)"), "{}", stall.words);
    assert!(stall.words.contains("rule tidy (by g-home)"), "{}", stall.words);
}

#[tokio::test]
async fn a_beat_a_second_late_or_less_logs_nothing() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;
    tokio::spawn(d.clone().watch());
    settle().await;

    let _call = d.begin(Work::call("sessions.prompt", "s-quiet-heron"));
    f.clock.advance(Duration::from_millis(1_250));
    settle().await;
    assert!(group(&d, LogKind::Stall).is_none());

    f.clock.advance(Duration::from_millis(1_251));
    settle().await;
    assert!(group(&d, LogKind::Stall).is_some());
}

/// A minute of beats, the process spending `share` of each on the CPU.
async fn a_minute(f: &FakeWorld, cpu: &FakeCpu, share: f64) {
    for _ in 0..240 {
        cpu.spend(Duration::from_millis(250).mul_f64(share));
        f.clock.advance(Duration::from_millis(250));
        settle().await;
    }
}

fn calls(d: &Diagnostics) {
    for (name, times) in [("sessions.prompt", 9), ("board.patch", 8), ("mail.send", 7), ("files.read", 6), ("asks.open", 3), ("tools.list", 2)] {
        for n in 0..times {
            let running = d.begin(Work::call(name, &format!("s-{}", n % 2)));
            if name == "files.read" {
                running.read();
                running.read();
            }
        }
    }
    for _ in 0..5 {
        d.begin(Work::rule("tidy", "g-home"));
    }
}

// traces: D7 keep "Each 60 s window over half a core logs one line naming the five most-called procedures and rule runs, their callers and the disk reads they caused"
#[tokio::test]
async fn a_window_over_half_a_core_logs_the_five_most_called_with_callers_and_reads() {
    let f = World::fake();
    let cpu = Arc::new(FakeCpu::default());
    let d = open(&f, cpu.clone()).await;
    tokio::spawn(d.clone().watch());
    settle().await;

    calls(&d);
    a_minute(&f, &cpu, 0.6).await;

    let busy = group(&d, LogKind::Busy).expect("a busy window was logged");
    assert_eq!(busy.count, 1);
    for named in ["60%", "sessions.prompt ×9 by s-0, s-1 (0 disk reads)", "files.read ×6 by s-0, s-1 (12 disk reads)", "rule tidy ×5 by g-home"] {
        assert!(busy.words.contains(named), "{named} in {}", busy.words);
    }
    assert!(!busy.words.contains("asks.open"), "{}", busy.words);
}

// traces: D7 keep "a quiet window logs nothing (0bfaa1af0)"
#[tokio::test]
async fn a_quiet_window_logs_nothing() {
    let f = World::fake();
    let cpu = Arc::new(FakeCpu::default());
    let d = open(&f, cpu.clone()).await;
    tokio::spawn(d.clone().watch());
    settle().await;

    calls(&d);
    a_minute(&f, &cpu, 0.4).await;

    assert!(group(&d, LogKind::Busy).is_none());
}

#[test]
fn the_process_cpu_clock_only_moves_forward() {
    let cpu = tend_diagnostics::ProcessCpu;
    let before = cpu.used();
    let spun: u64 = (0..200_000u64).map(std::hint::black_box).sum();
    assert!(spun > 0);
    assert!(cpu.used() >= before);
}

fn report(happened: &str, calls: Vec<Call>) -> Report {
    Report {
        by: Filer::Session(SessionId::parse("s-quiet-heron").unwrap()),
        title: "mail does not arrive".to_owned(),
        tried: "mailed s-gone".to_owned(),
        happened: happened.to_owned(),
        expected: "it arrives".to_owned(),
        evidence: vec![],
        calls,
    }
}

fn failed(answer: &str) -> Vec<Call> {
    vec![
        Call { procedure: "mail.send".to_owned(), answer: CallAnswer::Failed(answer.to_owned()) },
        Call { procedure: "board.patch".to_owned(), answer: CallAnswer::Done },
    ]
}

#[tokio::test]
async fn a_report_quoting_the_same_failed_answer_joins_the_first() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;
    let answer = "no session s-gone is on this daemon";

    let first = d.file(report(&format!("it said: {answer}"), failed(answer))).await.unwrap();
    let second = d.file(Report { title: "cannot reach a session".to_owned(), ..report(answer, failed(answer)) }).await.unwrap();

    assert_eq!(first, Filed::Opened { number: 1 });
    assert_eq!(second, Filed::Joined { number: 1, count: 2 });
    let kept = d.reports();
    assert_eq!(kept.len(), 1);
    assert_eq!((kept[0].title.as_str(), kept[0].filings.len()), ("mail does not arrive", 2));
}

#[tokio::test]
async fn a_report_naming_no_failed_answer_opens_its_own() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;

    let unquoted = d.file(report("nothing came", failed("no session s-gone is on this daemon"))).await.unwrap();
    let same_words = d.file(report("nothing came", failed("no session s-gone is on this daemon"))).await.unwrap();
    let no_calls = d.file(report("nothing came", vec![])).await.unwrap();

    assert_eq!([unquoted, same_words, no_calls], [Filed::Opened { number: 1 }, Filed::Opened { number: 2 }, Filed::Opened { number: 3 }]);
}

#[tokio::test]
async fn a_report_keeps_its_first_filings_and_counts_the_rest() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;
    let answer = "the disk is full";
    for _ in 0..30 {
        d.file(report(answer, failed(answer))).await.unwrap();
    }

    let kept = d.reports();
    assert_eq!((kept[0].count, kept[0].filings.len()), (30, 25));
}

#[tokio::test]
async fn kept_reports_and_their_numbers_survive_a_reopen() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;
    d.file(report("nothing came", vec![])).await.unwrap();
    f.clock.advance(Duration::from_secs(60));
    drop(d);

    let d = open(&f, Arc::default()).await;
    let kept = d.reports();
    assert_eq!(kept.len(), 1);
    assert_eq!((kept[0].number, kept[0].build.as_str()), (1, commit(1).as_str()));
    assert_eq!(kept[0].filings[0].at, FakeWorld::START);
    assert_eq!(d.file(report("nothing came", vec![])).await.unwrap(), Filed::Opened { number: 2 });
}

#[tokio::test]
async fn one_unreadable_report_is_dropped_and_the_rest_load() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;
    d.file(report("nothing came", vec![])).await.unwrap();
    drop(d);
    f.files.write_private(&reports_dir().join("00000002.json"), "{ not a report".into()).await.unwrap();
    f.files.write_private(Path::new("/data/reports/notes.txt"), "kept by someone".into()).await.unwrap();

    let d = open(&f, Arc::default()).await;

    assert_eq!(d.reports().iter().map(|r| r.number).collect::<Vec<_>>(), [1]);
    assert!(d.groups().iter().any(|g| g.kind == LogKind::Fault && g.subject.ends_with("00000002.json")));
}

// traces: D7 not "KI-20: dedupe per station"
#[tokio::test]
async fn two_callers_raising_one_condition_send_one_notice() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;
    let mut seen = d.notices();
    let down = |words: &str| Notice::Holds { subject: "machine devbox".to_owned(), reason: "unreachable", words: words.to_owned() };

    assert_eq!(d.notify(down("the devbox does not answer")), Notified::Raised);
    assert_eq!(d.notify(down("the devbox still does not answer")), Notified::AlreadyRaised);
    assert_eq!(d.notify(Notice::Holds { subject: "machine devbox".to_owned(), reason: "disk full", words: "no room".to_owned() }), Notified::Raised);

    seen.changed().await.unwrap();
    let open = seen.borrow_and_update().clone();
    assert_eq!(open.len(), 2);
    assert_eq!(open.iter().find(|n| n.reason == "unreachable").unwrap().words, "the devbox does not answer");
}

#[tokio::test]
async fn a_cleared_notice_wakes_its_watchers_once_and_may_be_raised_again() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;
    let holds = Notice::Holds { subject: "machine devbox".to_owned(), reason: "unreachable", words: "down".to_owned() };
    let cleared = Notice::Cleared { subject: "machine devbox".to_owned(), reason: "unreachable" };
    d.notify(holds.clone());
    let mut seen = d.notices();

    assert_eq!(d.notify(cleared.clone()), Notified::Cleared);
    assert!(seen.has_changed().unwrap());
    assert!(seen.borrow_and_update().is_empty());
    assert_eq!(d.notify(cleared), Notified::NotRaised);
    assert!(!seen.has_changed().unwrap());
    assert_eq!(d.notify(holds), Notified::Raised);
}

#[tokio::test]
async fn the_build_contains_its_head_and_every_earlier_commit() {
    let f = World::fake();
    let d = open(&f, Arc::default()).await;

    assert_eq!(d.build().head(), &commit(1));
    assert!([1, 2, 3].map(commit).iter().all(|c| d.build().contains(c)));
    assert!(!d.build().contains(&commit(4)));
}

#[tokio::test]
async fn a_daemon_can_open_file_and_watch_from_spawned_tasks() {
    let f = World::fake();
    let world = f.world.clone();
    let cpu: Arc<FakeCpu> = Arc::default();
    let (d, filed) = tokio::spawn(async move {
        let d = Diagnostics::open(reports_dir(), world, cpu, BuildInfo::new(commit(1), [])).await.unwrap();
        let filed = d.file(report("nothing came", vec![])).await.unwrap();
        (d, filed)
    })
    .await
    .unwrap();
    let watching = tokio::spawn(d.watch());

    assert_eq!(filed, Filed::Opened { number: 1 });
    assert!(!watching.is_finished());
    watching.abort();
}
