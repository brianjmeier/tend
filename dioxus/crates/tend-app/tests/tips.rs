//! Every press the app can draw that shows only a mark names itself and wears the kit's `Tip`, which
//! shows that name on hover and focus: walked in the source, so a press behind a branch counts too, and in
//! the rendered windows.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::fs;
use std::path::{Path, PathBuf};

use common::{El, render_in};
use dioxus::prelude::*;
use tend_app::windows::{Layout, Opening, Window, WindowId, WindowProps};
use tend_view::fixture::templates;
use tend_view::{BoardPath, Data, Subject, Templates};

fn sources(under: &Path, found: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(under).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            sources(&path, found);
        } else if path.extension().is_some_and(|extension| extension == "rs") {
            found.push(path);
        }
    }
}

/// The text from the `{` opening at `from` to the brace that closes it.
fn block(text: &str, from: usize) -> &str {
    let mut depth = 0;
    for (at, c) in text[from..].char_indices() {
        match c {
            '{' => depth += 1,
            '}' => depth -= 1,
            _ => {}
        }
        if depth == 0 && at > 0 {
            return &text[from..=from + at];
        }
    }
    &text[from..]
}

/// The presses in rsx `source`, each with what lies between its braces. A file input in a label is a
/// press too.
fn presses(source: &str) -> Vec<(bool, &str)> {
    let mut found = Vec::new();
    let mut at = 0;
    for line in source.split_inclusive('\n') {
        let body = line.trim_start();
        let opens = ["button {", "summary {", "DropdownMenuTrigger {", "label {"].iter().any(|press| body.starts_with(press));
        if let Some(brace) = line.find('{').filter(|_| opens) {
            let press = block(source, at + brace);
            if !body.starts_with("label") || press.contains("r#type: \"file\"") {
                found.push((body.starts_with("summary"), press));
            }
        }
        at += line.len();
    }
    found
}

/// Whether a literal among its children holds words: not an attribute's name or value, and more than
/// a mark.
fn shows_words(press: &str) -> bool {
    let mut at = 0;
    while let Some(open) = press[at..].find('"').map(|found| found + at) {
        let Some(close) = press[open + 1..].find('"').map(|found| found + open + 1) else { break };
        let before = press[..open].trim_end().bytes().last();
        let after = press[close + 1..].trim_start().bytes().next();
        let child = matches!(before, Some(b'{' | b'}' | b',' | b'>')) && after != Some(b':');
        if child && press[open + 1..close].chars().any(|c| c.is_alphanumeric() || c == '{') {
            return true;
        }
        at = close + 1;
    }
    false
}

/// A press of marks names itself, and wears a Tip that shows the name, or holds a face, which wears
/// its own. A `summary` must stay its `details`' first child, and a drag handle lies over what it
/// moves, so a name is all either has.
fn names_itself(summary: bool, press: &str) -> bool {
    let named = ["aria_label:", "\"aria-label\":"].iter().any(|name| press.contains(name));
    let handle = press.contains("draggable: true") && !press.contains("onclick");
    press.contains("View::Face") || press.contains("Face {") || (named && (summary || handle || press.contains("tipped")))
}

#[test]
fn the_walk_tells_a_press_of_marks_from_one_of_words() {
    assert!(!shows_words(r#"{ r#type: "button", "data-press": "", Glyph { d: X } }"#));
    assert!(!shows_words(r#"{ "data-copy": "", "⧉" }"#));
    assert!(shows_words(r#"{ r#type: "button", Glyph { d: X } "Stop" }"#));
    assert!(shows_words(r#"{ r#type: "button", onclick: send, "{name}" }"#));
    assert!(!names_itself(false, r#"{ r#type: "button", Glyph { d: X } }"#));
    assert!(!names_itself(false, r#"{ r#type: "button", aria_label: "Close", Glyph { d: X } }"#));
    assert!(names_itself(false, r#"{ r#type: "button", aria_label: "Close", ..tipped, Glyph { d: X } }"#));
    assert!(names_itself(true, r#"{ aria_label: "More", "⋯" }"#));
}

#[test]
fn no_press_in_the_app_shows_only_a_mark_without_a_name() {
    let mut files = Vec::new();
    sources(&Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut files);
    let (mut walked, mut nameless) = (0, Vec::new());
    for file in &files {
        let source = fs::read_to_string(file).unwrap();
        for (summary, press) in presses(&source) {
            walked += 1;
            if !shows_words(press) && !names_itself(summary, press) {
                nameless.push(format!("{}: {press}", file.display()));
            }
        }
    }

    assert!(walked > 50, "the walk found only {walked} presses");
    assert!(nameless.is_empty(), "these show only a mark, with no name or no Tip:\n{}", nameless.join("\n"));
}

fn window_on(subject: Subject) -> El {
    let mut layout = Layout::default();
    layout.open(WindowId(0), subject, Opening::Beside(tend_app::windows::Edge::Right));
    render_in(Window, WindowProps { id: WindowId(0) }, Data::fixture(), BoardPath::home(), move |dom| {
        let layout = dom.in_scope(ScopeId::ROOT, || Signal::new(layout));
        dom.provide_root_context(layout);
        dom.provide_root_context(Templates::new(templates()).unwrap());
    })
}

fn is_named(press: &El) -> bool {
    press.attr("aria-label").is_some() || press.all().iter().any(|el| el.attr("role") == Some("img") && el.attr("aria-label").is_some())
}

#[test]
fn every_press_drawn_in_a_window_has_words_or_a_name() {
    let boards = [Subject::Home, Subject::Settings, Subject::Garden("payments".parse().unwrap()), Subject::Agent("s-bold-finch".parse().unwrap())];
    for board in boards {
        let window = window_on(board.clone());
        let drawn = window.all();
        let presses = drawn.iter().filter(|el| matches!(el.tag, "button" | "summary"));
        for press in presses {
            let says = press.words().chars().any(char::is_alphanumeric);
            assert!(says || is_named(press), "on {board:?}, a press with no words and no name: {:?}", press.attrs);
        }
    }
}

#[test]
fn the_bars_presses_say_what_they_do() {
    let window = window_on(Subject::Home);
    let bar = window.with("data-tab-bar");
    let names: Vec<&str> = bar[0].tagged("button").iter().filter_map(|press| press.attr("aria-label")).collect();

    for name in ["New tab on Home", "Split this pane", "New window on Home"] {
        assert!(names.contains(&name), "{name} in {names:?}");
    }
    let split = bar[0].tagged("button").into_iter().find(|press| press.attr("aria-label") == Some("Split this pane")).unwrap();
    assert_eq!(window.tip_of(split).and_then(|tip| tip.attr("data-tip-keys")), Some("⌘\\"));
}

#[test]
fn a_new_tab_and_a_new_window_show_their_keys_in_their_tips() {
    let window = window_on(Subject::Home);
    let keys = |name: &str| {
        window.with("data-tip-keys").iter().find(|tip| tip.attr("data-tip") == Some(name)).and_then(|tip| tip.attr("data-tip-keys").map(str::to_owned))
    };

    assert_eq!(keys("New tab on Home").as_deref(), Some("⌘T"));
    assert_eq!(keys("New window on Home").as_deref(), Some("⌘N"));
}
