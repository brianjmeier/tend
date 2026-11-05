#![allow(clippy::unwrap_used, clippy::expect_used)]
//! What the compiled sheet must hold for the components' CSS to mean anything. `sheet_window.rs`
//! checks that it reaches a real window.

use std::collections::BTreeSet;
use std::path::Path;

use tend_app::sheet::SHEET;

fn sources(dir: &Path, found: &mut String) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            sources(&path, found);
        } else if path.extension().is_some_and(|extension| extension == "css" || extension == "rs") {
            found.push_str(&std::fs::read_to_string(path).unwrap());
        }
    }
}

fn name_at(text: &str) -> String {
    text.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '-').collect()
}

/// The custom properties `text` reads by a whole name; the one a `format!` finishes is checked by
/// slot below.
fn read_in(text: &str) -> BTreeSet<String> {
    let names = text.match_indices("var(--").map(|(at, _)| name_at(&text[at + "var(--".len()..]));
    names.filter(|name| !name.ends_with('-')).collect()
}

/// The custom properties `text` sets, in a rule or in a `style:` attribute.
fn set_in(text: &str) -> BTreeSet<String> {
    let names = text.match_indices("--").map(|(at, _)| (name_at(&text[at + 2..]), at + 2));
    names.filter(|(name, at)| text[at + name.len()..].trim_start().starts_with(':')).map(|(name, _)| name).collect()
}

#[test]
fn every_custom_property_the_components_read_is_set_by_the_sheet_or_by_a_component() {
    let mut source = String::new();
    sources(&Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut source);

    let read = read_in(&source);
    let set: BTreeSet<String> = set_in(SHEET).into_iter().chain(set_in(&source)).collect();

    let unset: Vec<_> = read.difference(&set).collect();
    assert!(unset.is_empty(), "read with var() but set nowhere: {unset:?}");
    assert!(read.len() > 20, "the walk found only {} properties", read.len());
}

#[test]
fn the_sheet_carries_light_and_dark_ink_and_both_fonts_as_data() {
    assert!(SHEET.contains("--color-ink:#292430"), "light ink");
    assert!(SHEET.contains("--color-ink:#f0ebf2"), "dark ink");
    for slot in 1..=7 {
        assert_eq!(SHEET.matches(&format!("--color-station-{slot}-mark:")).count(), 2, "a face's scarf slot {slot}, light and dark");
    }
    assert!(SHEET.contains("font-family:Geist"), "Geist's face");
    assert!(SHEET.contains("font-family:Caveat"), "Caveat's face");
    assert_eq!(SHEET.matches("url(data:font/woff2;base64,").count(), 2);
    assert!(!SHEET.contains("/assets/"), "a file left to a route the plain build does not serve");
}

#[test]
fn the_sheet_points_each_edition_at_the_route_the_atlases_are_served_from() {
    for edition in ["sage", "lavender", "ochre", "rose", "teal", "indigo", "berry", "blue"] {
        let url = format!("tend-sheet://atlas/tendy-{edition}.png");
        assert!(SHEET.contains(&url), "{url}");
        assert!(tend_app::face::atlas(&format!("/tendy-{edition}.png")).is_some(), "{edition}");
    }
    assert!(!SHEET.contains("url(data:image/png"), "eight atlases would grow the sheet by megabytes");
}
