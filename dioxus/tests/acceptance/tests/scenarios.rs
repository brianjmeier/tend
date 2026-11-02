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

// traces: C9 test "tools_follow_a_move"
#[test]
fn tools_follow_a_move() {
    check(&scenarios::TOOLS_FOLLOW_A_MOVE, Daemons::one);
}

// traces: C9 test "long_text_travels"
#[test]
fn long_text_travels() {
    check(&scenarios::LONG_TEXT_TRAVELS, Daemons::one);
}

// traces: C9 test "mail_to_a_session_that_is_not_there"
#[test]
fn mail_to_a_session_that_is_not_there() {
    check(&scenarios::MAIL_TO_A_SESSION_THAT_IS_NOT_THERE, Daemons::one);
}

// traces: C9 test "tracer"
#[test]
fn tracer() {
    check(&scenarios::TRACER, Daemons::one);
}

// traces: C9 test "revive_and_move_through_delivery"
#[test]
fn revive_and_move_through_delivery() {
    check(&scenarios::REVIVE_AND_MOVE_THROUGH_DELIVERY, Daemons::one);
}

// traces: D26 test "mail_both_ways_between_machines"
#[test]
fn mail_both_ways_between_machines() {
    check(&scenarios::MAIL_BOTH_WAYS_BETWEEN_MACHINES, Daemons::two);
}

// traces: D3 test "automations_off_start_nothing"
#[test]
fn automations_off_start_nothing() {
    check(&scenarios::AUTOMATIONS_OFF_START_NOTHING, Daemons::one);
}

// traces: D31 test "comments_reach_their_agent"
#[test]
fn comments_reach_their_agent() {
    check(&scenarios::COMMENTS_REACH_THEIR_AGENT, Daemons::one);
}

// traces: D11 keep "A rename names the session for the person from the identity revision it was read at"
#[test]
fn the_headers_verbs_reach_the_session() {
    check(&scenarios::THE_HEADERS_VERBS_REACH_THE_SESSION, Daemons::one);
}
