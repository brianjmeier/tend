#![allow(clippy::unwrap_used)]

use std::path::Path;

use tend_programs::record::{Recording, replay};
use tend_world::World;

/// Every recording a real-lane run of Codex wrote, under `dioxus/recordings/codex/`.
fn recorded() -> Vec<Recording> {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../recordings/codex");
    let files: Vec<_> = std::fs::read_dir(folder).map(|files| files.map(|file| file.unwrap().path()).collect()).unwrap_or_default();
    files.iter().map(|file| Recording::parse(&std::fs::read(file).unwrap()).unwrap_or_else(|fault| panic!("{}: {fault:?}", file.display()))).collect()
}

// Codex has no listed differences. The D5 half of the second Test (a relaunch on the same route
// lands once the turn ends and launches once) is tend-turns' own test; this lane adds Codex's
// recorded events once they exist.
// traces: P3 test "This port replays every recorded C6 scenario for its program and emits the scenario's expected semantic events, except for the differences listed for this program."
// traces: P3 test "Through the real D5 with Codex's recorded events"
// traces: P3 not "a hand-written event fixture"
#[test]
#[ignore = "manual lane: replays Codex's recordings, which Brian records with the installed Codex"]
fn manual_lane_every_recorded_scenario_replays_into_its_expected_events_reading_each_message_on_its_own() {
    let program = tend_codex::program(World::fake().world);
    let recordings = recorded();
    assert!(!recordings.is_empty(), "no recording of Codex to replay under dioxus/recordings/codex/");
    for recording in recordings {
        assert_eq!(replay(&program, &recording), recording.events, "{:?}", recording.scenario);
        tend_programs::contract::translation(&program, &recording);
    }
}
