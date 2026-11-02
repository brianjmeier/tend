#![cfg(feature = "real-process")]

// traces: C9 test "handover_two_binaries"
#[test]
fn handover_two_binaries() {
    acceptance::check_lane("handover_two_binaries", acceptance::scenarios::HANDOVER_TWO_BINARIES, acceptance::lane::handover_two_binaries);
}
