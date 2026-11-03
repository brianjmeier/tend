//! What the composer does to words before they go: ⌘S, walking back, and @.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use tend_app::catalog::conversation::drafting::{
    Browsing, Mention, Slash, Walk, byte_of_caret, caret_of_byte, complete_mention, history_step, mention_query_of, mention_rows, slash_rows, stash_restore,
    stash_toggle,
};
use tend_view::Data;

fn said(words: &[&str]) -> Vec<String> {
    words.iter().map(|words| (*words).to_owned()).collect()
}

#[test]
fn words_set_aside_come_back_latest_first_and_an_empty_stash_changes_nothing() {
    let (draft, stash) = stash_toggle("  first thought ", &[]);
    assert_eq!((draft.as_str(), stash.clone()), ("", said(&["first thought"])));

    let (draft, stash) = stash_toggle("second", &stash);
    assert_eq!((draft.as_str(), stash.clone()), ("", said(&["first thought", "second"])));

    let (draft, stash) = stash_toggle("", &stash);
    assert_eq!((draft.as_str(), stash.clone()), ("second", said(&["first thought"])));

    assert_eq!(stash_toggle("  ", &[]), ("  ".to_owned(), Vec::new()));
}

#[test]
fn bringing_words_back_sets_the_draft_aside_in_their_place() {
    let stash = said(&["a", "b", "c"]);

    assert_eq!(stash_restore("", &stash, 1), ("b".to_owned(), said(&["a", "c"])));
    assert_eq!(stash_restore("typed", &stash, 0), ("a".to_owned(), said(&["b", "c", "typed"])));
    assert_eq!(stash_restore("typed", &stash, 9), ("typed".to_owned(), stash));
}

#[test]
fn walking_back_starts_at_the_newest_and_walking_forward_past_it_returns_the_draft() {
    let history = said(&["one", "two"]);

    let (draft, browsing) = history_step(&history, None, "half typed", Walk::Older).unwrap();
    assert_eq!(draft, "two");
    let (draft, browsing) = history_step(&history, browsing.as_ref(), &draft, Walk::Older).unwrap();
    assert_eq!(draft, "one");
    assert_eq!(history_step(&history, browsing.as_ref(), &draft, Walk::Older), None, "nothing is older");

    let (draft, browsing) = history_step(&history, browsing.as_ref(), &draft, Walk::Newer).unwrap();
    assert_eq!(draft, "two");
    let (draft, browsing) = history_step(&history, browsing.as_ref(), &draft, Walk::Newer).unwrap();
    assert_eq!((draft.as_str(), browsing), ("half typed", None));
}

#[test]
fn a_draft_edited_during_a_walk_starts_a_new_one_and_down_alone_goes_nowhere() {
    let history = said(&["one", "two"]);
    let browsing = Browsing { index: 0, held: "old draft".to_owned() };

    assert_eq!(history_step(&history, Some(&browsing), "one and more", Walk::Newer), None);
    let (draft, browsing) = history_step(&history, Some(&browsing), "one and more", Walk::Older).unwrap();
    assert_eq!((draft.as_str(), browsing.unwrap().held.as_str()), ("two", "one and more"));

    assert_eq!(history_step(&[], None, "x", Walk::Older), None);
    assert_eq!(history_step(&history, None, "x", Walk::Newer), None);
}

#[test]
fn an_at_opens_at_a_word_start_and_not_inside_an_address_or_a_longer_word() {
    assert_eq!(mention_query_of("@", 1), Some(Mention { start: 0, query: String::new() }));
    assert_eq!(mention_query_of("ask @qu", 7), Some(Mention { start: 4, query: "qu".to_owned() }));
    assert_eq!(mention_query_of("ask @qu now", 7), Some(Mention { start: 4, query: "qu".to_owned() }));
    assert_eq!(mention_query_of("mail me@host", 12), None);
    assert_eq!(mention_query_of("ask @quiet", 7), None, "the caret sits inside the name");
    assert_eq!(mention_query_of("plain words", 5), None);
    assert_eq!(mention_query_of("naïve @x", 99), None);
}

#[test]
fn an_at_lists_other_agents_those_starting_with_it_first() {
    let mut data = Data::fixture();
    let template = data.agents[0].clone();
    let named = |callsign: &str, session: &str| {
        let mut agent = template.clone();
        agent.callsign = callsign.to_owned();
        agent.session = session.parse().unwrap();
        agent
    };
    data.agents =
        vec![named("bold-otter", "s-bold-otter"), named("otter-kin", "s-otter-kin"), named("me-otter", "s-me-otter"), named("calm-wren", "s-calm-wren")];

    let rows = mention_rows(&data.agents, "otter", &"s-me-otter".parse().unwrap());
    let names: Vec<_> = rows.iter().map(|agent| agent.callsign.as_str()).collect();

    assert_eq!(names, ["otter-kin", "bold-otter"]);
}

#[test]
fn finishing_an_at_puts_the_name_and_a_space_where_it_was_typed() {
    let mention = Mention { start: 4, query: "qu".to_owned() };

    let (draft, caret) = complete_mention("ask @qu now", &mention, "quiet-heron");

    assert_eq!(draft, "ask @quiet-heron  now");
    assert_eq!(&draft[..caret], "ask @quiet-heron ");
}

#[test]
fn a_caret_converts_between_the_webviews_count_and_bytes() {
    let draft = "é😀 @qu";

    assert_eq!(byte_of_caret(draft, 3), "é😀".len());
    assert_eq!(caret_of_byte(draft, "é😀".len()), 3);
    assert_eq!(byte_of_caret(draft, 99), draft.len());
}

#[test]
fn a_slash_opens_what_the_chat_can_do_and_words_past_it_are_the_persons_own() {
    assert_eq!(slash_rows("/"), [Slash::Compact, Slash::Continue, Slash::Reload]);
    assert_eq!(slash_rows("/co"), [Slash::Compact, Slash::Continue]);
    assert_eq!(slash_rows("/reload"), [Slash::Reload]);
    assert!(slash_rows("/nope").is_empty());
    assert!(slash_rows("/compact now").is_empty());
    assert!(slash_rows("not /compact").is_empty());
}
