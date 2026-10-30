#![allow(clippy::unwrap_used)]

use std::path::Path;

use tend_programs::record::{Recording, replay};
use tend_world::World;

/// Every recording a real-lane run of OpenCode wrote, under `dioxus/recordings/opencode/`.
fn recorded() -> Vec<Recording> {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../recordings/opencode");
    let files: Vec<_> = std::fs::read_dir(folder).map(|files| files.map(|file| file.unwrap().path()).collect()).unwrap_or_default();
    files.iter().map(|file| Recording::parse(&std::fs::read(file).unwrap()).unwrap_or_else(|fault| panic!("{}: {fault:?}", file.display()))).collect()
}

// OpenCode's listed difference: ACP has no turn start, so the port says `TurnStarted` itself when
// it sends a prompt; a recording keeps only the events its traffic carries.
// traces: P4 test "This port replays every recorded C6 scenario for its program and emits the scenario's expected semantic events, except for the differences listed for this program."
// traces: P4 not "a hand-written event fixture"
#[test]
#[ignore = "manual lane: replays OpenCode's recordings, which Brian records with the installed OpenCode"]
fn manual_lane_every_recorded_scenario_replays_into_its_expected_events_reading_each_message_on_its_own() {
    let program = tend_opencode::program(World::fake().world);
    let recordings = recorded();
    assert!(!recordings.is_empty(), "no recording of OpenCode to replay under dioxus/recordings/opencode/");
    for recording in recordings {
        assert_eq!(replay(&program, &recording), recording.events, "{:?}", recording.scenario);
        tend_programs::contract::translation(&program, &recording);
    }
}
