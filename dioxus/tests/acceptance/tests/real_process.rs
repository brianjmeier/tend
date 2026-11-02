#![cfg(feature = "real-process")]

// traces: C9 test "handover_two_binaries"
#[test]
fn handover_two_binaries() {
    acceptance::check_lane("handover_two_binaries", acceptance::scenarios::HANDOVER_TWO_BINARIES, acceptance::lane::handover_two_binaries);
}

// traces: D16 test "Two `tend-daemon` binaries link over P7's pipe"
#[test]
fn link_two_binaries() {
    acceptance::check_lane("link_two_binaries", acceptance::scenarios::LINK_TWO_BINARIES, acceptance::lane::link_two_binaries);
}
