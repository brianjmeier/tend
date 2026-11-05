//! The face (A5): the sprite's keyframes against the sprite manifest, the scarf's edition, the state dot
//! and the accessible name, and the catalog's face entry reading the live data.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::fmt::Write as _;

use common::{El, render, render_with};
use serde_json::Value;
use tend_app::catalog::{Show, ShowProps};
use tend_app::face::{Edition, Face, FaceProps, atlas};
use tend_view::{BoardPath, Data, Dot, Pose, Resolved, View};
use tend_wire::next::ScarfInfo;

const MANIFEST: &str = include_str!("../../../../backlog/tendy-companion/animation-sprites/bundle/manifest.json");
const CANONICAL: &[u8] = include_bytes!("../../../../backlog/tendy-companion/animation-sprites/bundle/tendy-canonical.png");
const EDITIONS: [&str; 8] = ["sage", "lavender", "ochre", "rose", "teal", "indigo", "berry", "blue"];
const SPRITE_SHEET: &str = include_str!("../src/face/sprite.css");
const FACE_SHEET: &str = include_str!("../src/face/face.css");
const TOKENS: &str = include_str!("../tailwind.css");

const POSES: [&str; 4] = ["quiet", "attentive", "working", "presenting"];

/// A percentage with at most eight decimals and no trailing zeros: Chromium redraws a frame at a
/// new offset when four decimals leave its cell a hair off the pixel grid.
fn percent(part: u64, whole: u64) -> String {
    let text = format!("{:.8}", part as f64 * 100.0 / whole as f64);
    format!("{}%", text.trim_end_matches('0').trim_end_matches('.'))
}

/// The CSS the manifest generates: per pose, keyframes that move `background-position` to each
/// frame at its exact millisecond offset, and the pose's rule with its static frame under it.
fn generated(manifest: &Value) -> String {
    let (frame_width, frame_height) = (manifest["grid"]["frameWidth"].as_u64().unwrap(), manifest["grid"]["frameHeight"].as_u64().unwrap());
    let (columns, rows) = (manifest["grid"]["columns"].as_u64().unwrap(), manifest["grid"]["rows"].as_u64().unwrap());
    let frames = manifest["framesmeta"]["canonical"].as_array().unwrap();
    let mut css = String::from("/* Generated from the sprite manifest; tests/face.rs fails when it drifts. */\n");
    for pose in POSES {
        let meta = &manifest["poses"][pose];
        let durations: Vec<u64> = meta["durationsMs"].as_array().unwrap().iter().map(|ms| ms.as_u64().unwrap()).collect();
        let total: u64 = durations.iter().sum();
        let mut own: Vec<&Value> = frames.iter().filter(|frame| frame["pose"] == pose).collect();
        own.sort_by_key(|frame| frame["frame"].as_u64().unwrap());
        let position = |n: usize| {
            let rect = &own[n]["rect"];
            let (column, row) = (rect["x"].as_u64().unwrap() / frame_width, rect["y"].as_u64().unwrap() / frame_height);
            format!("{} {}", percent(column * 100, (columns - 1) * 100), percent(row * 100, (rows - 1) * 100))
        };
        writeln!(css, "@keyframes tendy-{pose} {{").unwrap();
        let mut at = 0;
        for (n, ms) in durations.iter().enumerate() {
            writeln!(css, "  {} {{ background-position: {}; }}", percent(at, total), position(n)).unwrap();
            at += ms;
        }
        writeln!(css, "  100% {{ background-position: {}; }}\n}}", position(durations.len() - 1)).unwrap();
        let plays = if meta["playback"] == "loop" { "infinite" } else { "1 forwards" };
        let still = position(usize::try_from(meta["staticFrame"].as_u64().unwrap()).unwrap());
        writeln!(
            css,
            "[data-face][data-pose=\"{pose}\"] [data-sprite] {{\n  background-position: {still};\n  animation: tendy-{pose} {total}ms step-end {plays};\n}}"
        )
        .unwrap();
    }
    css
}

#[test]
fn the_sprite_keyframes_are_what_the_manifest_generates() {
    let manifest: Value = serde_json::from_str(MANIFEST).unwrap();

    let expected = generated(&manifest);

    assert!(SPRITE_SHEET == expected, "src/face/sprite.css drifted from the manifest; it should be:\n{expected}");
}

#[test]
fn each_pose_runs_for_the_manifests_cycle_and_presenting_holds_its_last_frame() {
    for (pose, cycle) in [("quiet", "2950ms"), ("attentive", "3050ms"), ("working", "1900ms"), ("presenting", "2250ms")] {
        let rule = SPRITE_SHEET.split(&format!("[data-pose=\"{pose}\"]")).nth(1).unwrap();

        assert!(rule.contains(&format!("animation: tendy-{pose} {cycle} step-end")), "{pose}: {rule}");
    }
    assert!(SPRITE_SHEET.contains("tendy-presenting 2250ms step-end 1 forwards"));
}

/// Contract pin: reduced motion is CSS and no browser runs here; it must stop every animation so
/// each pose's rule leaves the sprite on its static frame.
#[test]
fn under_reduced_motion_a_face_holds_its_poses_static_frame() {
    let reduced = FACE_SHEET.split("@media (prefers-reduced-motion: reduce)").nth(1).unwrap();

    assert!(reduced.contains("animation: none"), "{reduced}");
}

fn png_size(png: &[u8]) -> (u32, u32) {
    let word = |at: usize| u32::from_be_bytes(png[at..at + 4].try_into().unwrap());
    (word(16), word(20))
}

#[test]
fn every_edition_the_route_serves_is_the_bundles_atlas_scaled_uniformly_to_a_quarter() {
    let (width, height) = png_size(CANONICAL);

    for edition in EDITIONS {
        let served = atlas(&format!("/tendy-{edition}.png")).unwrap();
        assert_eq!(png_size(served), (width / 4, height / 4), "{edition}");
    }
    assert_eq!(atlas("/sheet.css"), None);
}

fn face(callsign: &str, scarf: &str, scarf_slot: u8, resolved: Resolved) -> El {
    let props = FaceProps { callsign: callsign.to_owned(), scarf: scarf.to_owned(), edition: Edition::of_slot(scarf_slot), resolved };
    render(Face, props, BoardPath::home())
}

fn resolved(dot: Dot, pose: Pose, word: &str) -> Resolved {
    Resolved { dot, pose, word: word.to_owned() }
}

fn root(page: &El) -> &El {
    page.with("data-face")[0]
}

#[test]
fn a_face_is_named_by_callsign_scarf_and_word_so_colour_is_never_the_only_signal() {
    let page = face("calm-otter", "Spec writer", 4, resolved(Dot::You, Pose::Attentive, "waiting on you"));

    let el = root(&page);
    assert_eq!((el.attr("role"), el.attr("aria-label")), (Some("img"), Some("calm-otter, Spec writer, waiting on you")));
}

#[test]
fn a_face_wears_its_pose_and_shows_a_dot_only_when_the_person_is_needed() {
    let shown = |dot, pose| {
        let page = face("bold-finch", "Builder", 1, resolved(dot, pose, "word"));
        let el = root(&page);
        (
            el.attr("data-pose").unwrap().to_owned(),
            page.with("data-state-dot").iter().map(|dot| dot.attr("data-state-dot").unwrap().to_owned()).collect::<Vec<_>>(),
        )
    };

    assert_eq!(shown(Dot::None, Pose::Working), ("working".to_owned(), vec![]));
    assert_eq!(shown(Dot::None, Pose::Presenting), ("presenting".to_owned(), vec![]));
    assert_eq!(shown(Dot::You, Pose::Attentive), ("attentive".to_owned(), vec!["you".to_owned()]));
    assert_eq!(shown(Dot::Stall, Pose::Quiet), ("quiet".to_owned(), vec!["stall".to_owned()]));
}

#[test]
fn a_face_wears_its_slots_edition_and_a_scarf_with_no_slot_is_grey() {
    let wears = |slot| root(&face("bold-finch", "Builder", slot, resolved(Dot::None, Pose::Quiet, "idle"))).attr("data-edition").unwrap().to_owned();

    assert_eq!(wears(1), "sage");
    assert_eq!(wears(3), "ochre");
    assert_eq!(wears(6), "indigo");
    assert_eq!(wears(7), "berry");
    assert_eq!(wears(0), "grey");
    assert_eq!(wears(8), "grey");
}

#[test]
fn homes_scarf_is_blue_whatever_its_slot_and_a_code_only_scarf_has_no_edition() {
    let scarf = |id: &str, slot, code_only| ScarfInfo { id: id.parse().unwrap(), name: id.to_owned(), slot, code_only, base: true, pickable: true };

    assert_eq!(Edition::of(&scarf("home", 2, false)), Edition::Blue);
    assert_eq!(Edition::of(&scarf("builder", 2, false)), Edition::Lavender);
    assert_eq!(Edition::of(&scarf("larder", 2, true)), Edition::Grey);
}

#[test]
fn no_face_draws_a_ring() {
    assert!(!FACE_SHEET.split("[data-state-dot]").next().unwrap().contains("border"), "{FACE_SHEET}");
    assert!(root(&face("bold-finch", "Builder", 1, resolved(Dot::None, Pose::Quiet, "idle"))).attr("style").is_none());
}

fn show_face(session: &str, data: Data) -> El {
    let view = View::from_value(serde_json::json!({ "kind": "face", "session": session }));
    render_with(Show, ShowProps { view }, data, BoardPath::home())
}

#[test]
fn a_drawn_face_shows_the_agents_live_state_scarf_and_callsign_from_the_data() {
    let mut data = Data::fixture();
    let before = show_face("s-quiet-heron", data.clone());
    data.agents[1].state = tend_view::WorkState::Working { verb: "fixing tests".to_owned() };
    let after = show_face("s-quiet-heron", data);

    let named = |page: &El| (root(page).attr("aria-label").unwrap().to_owned(), root(page).attr("data-edition") == Some("sage"));
    assert_eq!(named(&before), ("quiet-heron, Builder, silent 18 min".to_owned(), true));
    assert_eq!(named(&after).0, "quiet-heron, Builder, fixing tests");
    assert_eq!(before.with("data-view")[0].attr("data-view"), Some("face"));
}

#[test]
fn a_face_for_a_session_the_data_does_not_hold_says_it_is_gone() {
    let page = show_face("s-gone-lark", Data::fixture());

    let el = root(&page);
    assert_eq!((el.attr("aria-label"), el.attr("data-pose")), (Some("s-gone-lark, gone"), Some("quiet")));
    assert_eq!(el.attr("data-edition"), Some("grey"));
}

#[test]
fn a_face_drawn_with_its_own_state_is_the_cant_show_this_box() {
    let view = View::from_value(serde_json::json!({ "kind": "face", "session": "s-bold-finch", "state": { "state": "idle" } }));

    let page = render(Show, ShowProps { view }, BoardPath::home());

    assert_eq!(page.with("data-view")[0].attr("data-view"), Some("unknown"));
}

/// A colour token's value in the light (`@theme`) or dark block of the copied sheet.
fn token(dark: bool, name: &str) -> (u8, u8, u8) {
    let block = if dark { TOKENS.split("\n:root[data-appearance=\"dark\"]").nth(1).unwrap() } else { TOKENS.split("@theme").nth(1).unwrap() };
    let line = block.lines().find(|line| line.trim_start().starts_with(&format!("{name}:"))).unwrap();
    let hex = line.split('#').nth(1).unwrap();
    let byte = |at: usize| u8::from_str_radix(&hex[at..at + 2], 16).unwrap();
    (byte(0), byte(2), byte(4))
}

fn contrast(a: (u8, u8, u8), b: (u8, u8, u8)) -> f64 {
    let channel = |c: u8| {
        let unit = f64::from(c) / 255.0;
        if unit <= 0.04045 { unit / 12.92 } else { ((unit + 0.055) / 1.055).powf(2.4) }
    };
    let luminance = |(r, g, b): (u8, u8, u8)| 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    let (x, y) = (luminance(a), luminance(b));
    (x.max(y) + 0.05) / (x.min(y) + 0.05)
}

/// Each palette colour, as a scarf or a garden's tile, stands out from the card at 3:1 in both
/// appearances, and its text reads on its wash at 4.5:1.
#[test]
fn every_palette_colour_stands_out_from_the_card_and_its_text_reads_on_its_wash() {
    for dark in [false, true] {
        let card = token(dark, "--color-card");
        for slot in 1..=7 {
            let mark = format!("--color-station-{slot}-mark");
            assert!(contrast(token(dark, &mark), card) >= 3.0, "{mark} on the card, dark {dark}");
            let (text, wash) = (format!("--color-station-{slot}-text"), format!("--color-station-{slot}-wash"));
            assert!(contrast(token(dark, &text), token(dark, &wash)) >= 4.5, "{text} on its wash, dark {dark}");
        }
    }
}

/// The amber dot sits on the ochre scarf (slot 3) and the red dot on the rose scarf (slot 4).
/// Their hues are close, so the dot's 2 px card-coloured border is what keeps them apart: the dot
/// and the scarf each stand out from the card at 3:1, in both appearances.
#[test]
fn the_state_dot_stays_distinct_from_the_ochre_and_rose_scarves() {
    for dark in [false, true] {
        let card = token(dark, "--color-card");
        for (dot, scarf) in [("--color-amber", "--color-station-3-mark"), ("--color-red", "--color-station-4-mark")] {
            assert!(contrast(token(dark, dot), card) >= 3.0, "{dot} on the card, dark {dark}");
            assert!(contrast(token(dark, scarf), card) >= 3.0, "{scarf} on the card, dark {dark}");
        }
    }
    let dot_rule = FACE_SHEET.split("[data-state-dot]").nth(1).unwrap();
    assert!(dot_rule.contains("border: 2px solid var(--color-card)"), "{dot_rule}");
}
