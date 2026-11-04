#![cfg(feature = "real-process")]

// traces: C9 test "handover_two_binaries"
#[test]
fn handover_two_binaries() {
    acceptance::check_lane("handover_two_binaries", acceptance::scenarios::HANDOVER_TWO_BINARIES, acceptance::lane::handover_two_binaries);
}

// traces: D16 test "binaries link over P7's pipe"
#[test]
fn link_two_binaries() {
    acceptance::check_lane("link_two_binaries", acceptance::scenarios::LINK_TWO_BINARIES, acceptance::lane::link_two_binaries);
}

// traces: D16 test "the person's Reload has the far daemon taken over and the link connects again"
#[test]
fn machine_presses_two_binaries() {
    acceptance::check_lane("machine_presses_two_binaries", acceptance::scenarios::LINK_TWO_BINARIES, acceptance::lane::machine_presses_two_binaries);
}

// traces: D17 test "binaries pair a phone over the door"
#[test]
fn phone_pairs_with_the_binary() {
    acceptance::check_lane("phone_pairs_with_the_binary", acceptance::scenarios::PHONE_PAIRS_WITH_THE_BINARY, acceptance::lane::phone_pairs_with_the_binary);
}

// traces: C3 test "Two Installs derived from two checkout paths share no directory"
#[test]
fn checkout_daemon_runs_on_its_checkouts_install() {
    acceptance::check_lane(
        "checkout_daemon_runs_on_its_checkouts_install",
        acceptance::scenarios::CHECKOUT_DAEMON,
        acceptance::lane::checkout_daemon_runs_on_its_checkouts_install,
    );
}
