#![allow(clippy::unwrap_used)]

use std::path::Path;

use tend_programs::record::{Recording, replay};
use tend_world::World;

/// Every recording a real-lane run of Pi wrote, under `dioxus/recordings/pi/`.
fn recorded() -> Vec<Recording> {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../recordings/pi");
    let files: Vec<_> = std::fs::read_dir(folder).map(|files| files.map(|file| file.unwrap().path()).collect()).unwrap_or_default();
    files.iter().map(|file| Recording::parse(&std::fs::read(file).unwrap()).unwrap_or_else(|fault| panic!("{}: {fault:?}", file.display()))).collect()
}

// Pi's listed difference: the port names the session at launch (`Resumable`), not Pi's traffic,
// so a recording keeps only the events the traffic carries.
// traces: P1 test "This port replays every recorded C6 scenario for its program and emits the scenario's expected semantic events, except for the differences listed for this program."
// traces: P1 not "a hand-written event fixture"
#[test]
fn every_recorded_scenario_replays_into_its_expected_events_reading_each_message_on_its_own() {
    let program = tend_pi::program(World::fake().world, "/homes".into());
    let recordings = recorded();
    assert!(!recordings.is_empty(), "no recording of Pi to replay: run record.rs's manual lane");
    for recording in recordings {
        assert_eq!(recording.program, tend_programs::Program::name(&program));
        assert_eq!(replay(&program, &recording), recording.events, "{:?}", recording.scenario);
        tend_programs::contract::translation(&program, &recording);
    }
}
