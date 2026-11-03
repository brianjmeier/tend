//! What A21 (settings: machines, memory floor, updates) needs from D16 across the edge: each press it
//! offers (sign in again, provision, update, files, the floor) answers once in words it can show, and
//! the link each machine row reads is the one D16 keeps in `Links`.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use tend_link::{Channel, FakePipe, Lane, Link, LinkFault, Pipe};
use tend_machines::{Admission, Machines, MemoryAsk, StartedBy};
use tend_wire::next::{Answer, MachineReason, RefusalKind};
use tend_wire::stream::BuildId;
use tend_world::{BoxFuture, Bytes, Exit, Install, MachineId, Output, World};
use tokio::sync::watch;

type LinkMap = BTreeMap<MachineId, Arc<Link>>;

/// C7's fake, counting every script handed to it, so a press resent by itself shows.
#[derive(Clone, Default)]
struct Counted {
    fake: FakePipe,
    runs: Arc<AtomicUsize>,
    scripts: Arc<Mutex<Vec<Bytes>>>,
}

impl Pipe for Counted {
    fn open(&self, m: &MachineId, lane: Lane) -> BoxFuture<'_, Result<Channel, LinkFault>> {
        self.fake.open(m, lane)
    }

    fn run(&self, m: &MachineId, script: Bytes) -> BoxFuture<'_, Result<Output, LinkFault>> {
        self.runs.fetch_add(1, Ordering::SeqCst);
        if let Ok(mut scripts) = self.scripts.lock() {
            scripts.push(script.clone());
        }
        self.fake.run(m, script)
    }
}

struct Home {
    machines: Machines,
    links: watch::Receiver<LinkMap>,
    pipe: Counted,
    install: Install,
    _world: tend_world::FakeWorld,
}

fn machine(name: &str) -> MachineId {
    MachineId::parse(name).unwrap()
}

fn answered(exit: i32, stdout: &str, stderr: &str) -> Output {
    Output { exit: Exit::Code(exit), stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::from(stderr.to_owned()) }
}

fn home() -> Home {
    let fake = World::fake();
    let install = Install::for_home(Path::new("/home/person"));
    let (sender, links) = watch::channel(LinkMap::new());
    let machines = Machines::new(fake.world.clone(), install.clone(), sender);
    Home { machines, links, pipe: Counted::default(), install, _world: fake }
}

impl Home {
    fn with_devbox(self) -> Home {
        self.machines.add(machine("devbox"), Arc::new(self.pipe.clone()));
        self
    }
}

#[tokio::test]
async fn a_machine_row_reads_the_link_d16_started_and_loses_it_when_the_machine_is_removed() {
    let home = home().with_devbox();
    let first = home.links.borrow().get(&machine("devbox")).cloned();
    assert!(first.is_some(), "an added machine's link is in Links for A21's row to read");

    home.machines.add(machine("devbox"), Arc::new(home.pipe.clone()));
    let again = home.links.borrow().get(&machine("devbox")).cloned();
    assert!(
        matches!((first, again), (Some(a), Some(b)) if Arc::ptr_eq(&a, &b)),
        "adding a linked machine again keeps its one link, so a row's link state is not reset"
    );

    home.machines.remove(&machine("devbox"));
    assert!(!home.links.borrow().contains_key(&machine("devbox")), "a removed machine's row has no link left");
}

#[tokio::test]
async fn a_signed_out_machine_answers_signed_out_so_a21_offers_sign_in_again() {
    let home = home().with_devbox();
    home.pipe.fake.refuse(&machine("devbox"), LinkFault::SignedOut);

    let Answer::Refused(refusal) = home.machines.provision(&machine("devbox")).await else { panic!("a signed-out machine refuses") };
    let RefusalKind::Machine(fault) = &refusal.kind else { panic!("signed out is the machine's fault, not {:?}", refusal.kind) };
    assert_eq!(fault.id, "devbox");
    assert_eq!(fault.reason, MachineReason::SignedOut);
    assert!(refusal.why.contains("sign in to devbox again"), "the words A21 shows: {}", refusal.why);

    let Err(files) = home.machines.files(&machine("devbox")).await else { panic!("files of a signed-out machine are refused") };
    assert!(matches!(&files.kind, RefusalKind::Machine(fault) if fault.reason == MachineReason::SignedOut));
}

// traces: D16 not "Setup sync and activation confirm that loop on a lost reply"
#[tokio::test]
async fn a_lost_reply_answers_once_that_the_work_may_have_run_and_is_never_sent_again_by_itself() {
    let home = home().with_devbox();
    home.pipe.fake.refuse(&machine("devbox"), LinkFault::Unreachable);

    let Answer::Refused(refusal) = home.machines.update(&machine("devbox"), BuildId::from_static("alpha.2")).await else { panic!("a lost reply refuses") };
    assert!(matches!(&refusal.kind, RefusalKind::Machine(fault) if fault.reason == MachineReason::Deadline), "{:?}", refusal.kind);
    assert!(refusal.why.contains("may have run"), "A21 says the update may have run: {}", refusal.why);
    tokio::task::yield_now().await;
    assert_eq!(home.pipe.runs.load(Ordering::SeqCst), 1, "only the person's next press sends it again");
}

#[tokio::test]
async fn an_update_the_machine_refuses_answers_invalid_in_the_machines_own_words() {
    let home = home().with_devbox();
    home.pipe.fake.shell(&machine("devbox"), |_| answered(1, "", "build alpha.9 is not staged"));

    let Answer::Refused(refusal) = home.machines.update(&machine("devbox"), BuildId::from_static("alpha.9")).await else {
        panic!("an unstaged build is refused")
    };
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("devbox") && refusal.why.contains("build alpha.9 is not staged"), "{}", refusal.why);
}

#[tokio::test]
async fn a_press_on_a_machine_no_longer_known_names_the_closest_machines() {
    let home = home().with_devbox();
    let Answer::Refused(refusal) = home.machines.provision(&machine("devbx")).await else { panic!("an unknown machine is refused") };
    assert!(matches!(&refusal.kind, RefusalKind::Unknown { closest } if closest.iter().any(|c| c == "devbox")), "{refusal:?}");
}

#[tokio::test]
async fn provisioning_succeeds_through_the_machines_shell_once() {
    let home = home().with_devbox();
    home.pipe.fake.shell(&machine("devbox"), |_| answered(0, "", ""));
    assert!(matches!(home.machines.provision(&machine("devbox")).await, Answer::Done(_)));
    assert_eq!(home.pipe.runs.load(Ordering::SeqCst), 1);
}

// Contract pin: the far machine's systemd is a system these tests cannot run, and the unit's name is
// what it reads; the Rust app's own service must never take over the TS app's.
// traces: D16 not "the TS app's remote service name"
#[tokio::test]
async fn provisioning_names_the_rust_apps_own_service_never_the_ts_apps() {
    let home = home().with_devbox();
    home.pipe.fake.shell(&machine("devbox"), |_| answered(0, "", ""));
    let _ = home.machines.provision(&machine("devbox")).await;
    let scripts = home.pipe.scripts.lock().map(|s| s.clone()).unwrap_or_default();
    let text: String = scripts.iter().map(|s| String::from_utf8_lossy(s).into_owned()).collect();
    assert!(text.contains(&home.install.launchd_label), "the unit is named for this install");
    assert!(!text.contains("michiadas"), "the TS app's service name never appears");
}

#[tokio::test]
async fn the_memory_floor_a21_sets_holds_back_a_start_that_would_cross_it() {
    let blind = home();
    let home = home();
    let ask = |key: &str, bytes| MemoryAsk { owner: "person".into(), key: key.into(), bytes, by: StartedBy::Person };
    assert_eq!(blind.machines.admit(ask("unread", 1 << 40)).await, Admission::Admitted, "with no reading every start goes");

    let meminfo = format!("MemTotal: {} kB\nMemAvailable: {} kB\n", 16 << 20, 8 << 20);
    home._world.world.files.create_dir_all(Path::new("/proc")).await.unwrap();
    home._world.world.files.write_atomic(Path::new("/proc/meminfo"), Bytes::from(meminfo)).await.unwrap();
    let state = tend_state::Writer::open(Path::new("/state"), &home._world.world).await.unwrap().0;
    home.machines.set_floor(&state, Some(6 << 30)).await.unwrap();
    assert!(matches!(home.machines.admit(ask("big", 3 << 30)).await, Admission::Waiting { .. }), "8 GiB free less 3 crosses the person's 6 GiB floor");
    home.machines.withdraw("person", "big");

    home.machines.set_floor(&state, None).await.unwrap();
    assert_eq!(home.machines.admit(ask("small", 3 << 30)).await, Admission::Admitted, "without the person's floor, a quarter of 16 GiB holds");
}
