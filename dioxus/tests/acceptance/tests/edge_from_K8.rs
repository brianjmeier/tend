#![allow(clippy::expect_used)]

//! K8 (state, boot and handover) across C9's edge: the scenarios D32 and D34 finish on, and the
//! daemons a scenario composes them on.

use std::sync::Mutex;

use acceptance::scenarios::{self, HANDOVER_MID_TURN, HANDOVER_TWO_BINARIES};
use acceptance::{DaemonHandle, Daemons, Fakes, Harness, KiGroup, ModuleId, arm, check, check_lane, steps, waits_on};
use futures::future::BoxFuture;
use tend_world::{Install, World};

const BOOT: ModuleId = ModuleId("D32");
const HANDOVER: ModuleId = ModuleId("D34");

struct Composed {
    data_dir: std::path::PathBuf,
    socket: std::path::PathBuf,
    machine: String,
}

/// A harness that keeps nothing running and notes what each daemon was composed on.
#[derive(Default)]
struct Noting(Mutex<Vec<Composed>>);

impl Harness for Noting {
    fn compose(&self, _w: World, install: Install, fakes: Fakes) -> BoxFuture<'_, DaemonHandle> {
        self.0.lock().expect("one test at a time").push(Composed {
            data_dir: install.data_dir,
            socket: install.socket,
            machine: format!("{:?}", fakes.machine),
        });
        Box::pin(async { DaemonHandle { running: Box::new(()), app: "noting".to_owned() } })
    }
}

fn sorted(mut ids: Vec<ModuleId>) -> Vec<ModuleId> {
    ids.sort();
    ids
}

fn on_runtime(f: impl std::future::Future<Output = ()>) {
    tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("a runtime").block_on(f);
}

#[test]
fn handover_mid_turn_is_listed_for_group_8_on_boot_handover_turns_and_the_helper() {
    assert!(scenarios::ALL.iter().any(|s| s.name == "handover_mid_turn"), "the card's scenario is in ALL");
    assert!(HANDOVER_MID_TURN.groups.contains(&KiGroup("8")));
    assert_eq!(sorted(HANDOVER_MID_TURN.needs.to_vec()), sorted(vec![BOOT, HANDOVER, ModuleId("D5"), ModuleId("D8")]));
}

#[test]
fn handover_mid_turn_waits_only_on_turns_and_the_helper_once_boot_and_handover_are_wired() {
    let left = waits_on(HANDOVER_MID_TURN.needs, &[BOOT, HANDOVER]);

    assert_eq!(sorted(left), sorted(vec![ModuleId("D5"), ModuleId("D8")]));
}

#[test]
fn handover_mid_turn_waits_on_nothing_once_its_needs_are_wired() {
    assert!(waits_on(HANDOVER_MID_TURN.needs, HANDOVER_MID_TURN.needs).is_empty());
}

#[test]
fn the_two_binary_lane_waits_on_boot_and_handover() {
    assert!(HANDOVER_TWO_BINARIES.contains(&BOOT));
    assert!(HANDOVER_TWO_BINARIES.contains(&HANDOVER));
}

#[test]
fn an_unwired_handover_scenario_and_lane_pass_without_a_harness() {
    check(&HANDOVER_MID_TURN, Daemons::one);
    check_lane("handover_two_binaries", HANDOVER_TWO_BINARIES);
}

#[test]
#[should_panic]
fn an_armed_handover_scenario_with_no_harness_fails() {
    arm(&HANDOVER_MID_TURN, Daemons::one, None, HANDOVER_MID_TURN.needs);
}

#[test]
fn two_daemons_are_composed_on_their_own_data_folders_sockets_and_machines() {
    let noting = Noting::default();

    let _daemons = Daemons::two(&noting);

    let composed = noting.0.lock().expect("composed");
    assert_eq!(composed.len(), 2);
    assert_ne!(composed[0].data_dir, composed[1].data_dir, "each state writer has its own folder");
    assert_ne!(composed[0].socket, composed[1].socket);
    assert_ne!(composed[0].machine, composed[1].machine);
    for c in composed.iter() {
        assert!(!c.data_dir.to_string_lossy().contains("dev.michiadas.tend"), "never the TS app's data");
    }
}

#[test]
fn one_daemon_is_composed_once() {
    let noting = Noting::default();

    let _daemons = Daemons::one(&noting);

    assert_eq!(noting.0.lock().expect("composed").len(), 1);
}

#[test]
fn the_hand_over_step_composes_the_newcomer_on_the_old_daemons_machine_and_install() {
    let noting = Noting::default();
    let mut daemons = Daemons::one(&noting);

    on_runtime(steps::hand_over(&mut daemons, 0));

    let composed = noting.0.lock().expect("composed");
    assert_eq!(composed.len(), 2, "the newcomer was composed once, beside the old daemon");
    let (old, new) = (&composed[0], &composed[1]);
    assert_eq!((&new.data_dir, &new.socket, &new.machine), (&old.data_dir, &old.socket, &old.machine), "the two contest one writer and one socket");
}

#[test]
#[should_panic(expected = "D7")]
fn the_logged_step_names_the_diagnostics_module_it_waits_on() {
    let noting = Noting::default();
    let daemons = Daemons::one(&noting);

    on_runtime(async {
        steps::logged(&daemons, 0).await;
    });
}
