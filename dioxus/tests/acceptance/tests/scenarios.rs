use acceptance::{Daemons, check, scenarios};

// traces: C9 test "stop_during_mail_delivery"
#[test]
fn stop_during_mail_delivery() {
    check(&scenarios::STOP_DURING_MAIL_DELIVERY, Daemons::one);
}

// traces: C9 test "ask_answered_from_home_across_two_daemons"
#[test]
fn ask_answered_from_home_across_two_daemons() {
    check(&scenarios::ASK_ANSWERED_FROM_HOME_ACROSS_TWO_DAEMONS, Daemons::two);
}

// traces: C9 test "end_frees_everything"
#[test]
fn end_frees_everything() {
    check(&scenarios::END_FREES_EVERYTHING, Daemons::one);
}

// traces: C9 test "cancel_table"
#[test]
fn cancel_table() {
    check(&scenarios::CANCEL_TABLE, Daemons::two);
}

// traces: C9 test "handover_mid_turn"
#[test]
fn handover_mid_turn() {
    check(&scenarios::HANDOVER_MID_TURN, Daemons::one);
}

// traces: C9 test "c2_round_trip"
#[test]
fn c2_round_trip() {
    check(&scenarios::C2_ROUND_TRIP, Daemons::one);
}
