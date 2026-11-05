//! A new ask out of view raises one notice; a system notification only while the window is away.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use tend_app::catalog::ask_notices::{Noticing, note_of};
use tend_view::{Ask, Asker, Data};
use tend_wire::next::{AskOption, Question, Wait};

fn asked(id: &str, session: &str, wait: Wait) -> Ask {
    Ask {
        id: id.parse().unwrap(),
        from: Asker::Session(session.parse().unwrap()),
        context: "Why it asks.".to_owned(),
        questions: vec![Question {
            question: "Per endpoint or per plan?\nLonger words.".to_owned(),
            options: vec![AskOption { label: "Per plan".to_owned(), consequence: "One setting.".to_owned(), lean: true, whole: None }],
        }],
        wait,
        raised_at: "2026-11-03T10:31:00Z".parse().unwrap(),
        answer_by: "2026-11-03T23:00:00Z".parse().unwrap(),
        field: Default::default(),
    }
}

fn ids(noticing: &Noticing) -> Vec<String> {
    noticing.standing().iter().map(ToString::to_string).collect()
}

#[test]
fn asks_open_when_the_app_first_reads_raise_nothing_and_each_later_ask_raises_once() {
    let mut noticing = Noticing::default();
    let old = asked("ask-old", "s-one", Wait::Blocks);

    assert!(noticing.read(std::slice::from_ref(&old), &[]).is_empty());
    assert!(ids(&noticing).is_empty());

    let asks = [old, asked("ask-new", "s-two", Wait::Blocks)];
    let fresh = noticing.read(&asks, &[]);
    assert_eq!(fresh.iter().map(|ask| ask.id.to_string()).collect::<Vec<_>>(), ["ask-new"]);
    assert_eq!(ids(&noticing), ["ask-new"]);

    assert!(noticing.read(&asks, &[]).is_empty(), "once");
    assert_eq!(ids(&noticing), ["ask-new"], "and it stands");
}

#[test]
fn an_ask_from_the_board_in_view_raises_nothing_even_after_leaving_it() {
    let mut noticing = Noticing::default();
    noticing.read(&[], &[]);
    let asks = [asked("ask-new", "s-two", Wait::Blocks)];
    let viewing = [Asker::Session("s-two".parse().unwrap())];

    assert!(noticing.read(&asks, &viewing).is_empty());
    assert!(noticing.read(&asks, &[]).is_empty(), "the person saw it");
}

#[test]
fn a_newer_ask_joins_the_notice_a_closed_one_leaves_it_and_dismissing_clears_it() {
    let mut noticing = Noticing::default();
    noticing.read(&[], &[]);
    let first = asked("ask-a", "s-one", Wait::Blocks);
    let second = asked("ask-b", "s-two", Wait::Blocks);

    noticing.read(std::slice::from_ref(&first), &[]);
    noticing.read(&[first, second.clone()], &[]);
    assert_eq!(ids(&noticing), ["ask-a", "ask-b"]);

    noticing.read(std::slice::from_ref(&second), &[]);
    assert_eq!(ids(&noticing), ["ask-b"]);

    noticing.dismiss();
    assert!(ids(&noticing).is_empty());
    assert!(noticing.read(&[second], &[]).is_empty(), "dismissed stays dismissed");
}

#[test]
fn a_notification_names_who_asks_its_first_line_and_whether_it_waits() {
    let data = Data::fixture();
    let session = data.agents[0].session.to_string();

    let (title, body) = note_of(&asked("a", &session, Wait::Blocks), &data);
    assert_eq!((title, body.as_str()), (data.agents[0].callsign.clone(), "Waiting: Per endpoint or per plan?"));

    let (_, body) = note_of(&asked("a", &session, Wait::Assumption("per plan".to_owned())), &data);
    assert_eq!(body, "Per endpoint or per plan?");
}
