//! What the sheets may cut short and square off: real content wraps and every frame is rounded, so a
//! new exception has to be named here.
#![allow(clippy::unwrap_used, clippy::expect_used)]

const SHEETS: [&str; 6] = [
    include_str!("../src/catalog/regions.css"),
    include_str!("../src/catalog/catalog.css"),
    include_str!("../src/windows/windows.css"),
    include_str!("../src/palette/palette.css"),
    include_str!("../src/board/board.css"),
    include_str!("../src/board/pane_head.css"),
];

/// The selector of each rule whose body holds `declaration`.
fn selectors_with(declaration: &str) -> Vec<String> {
    let mut found = Vec::new();
    for sheet in SHEETS {
        for rule in sheet.split('}') {
            let Some((selector, body)) = rule.split_once('{') else { continue };
            if body.contains(declaration) {
                let selector = selector.lines().filter(|line| !line.trim_start().starts_with("/*")).collect::<Vec<_>>().join(" ");
                found.push(selector.trim().to_owned());
            }
        }
    }
    found.sort();
    found
}

#[test]
fn only_these_are_cut_short_each_with_its_whole_text_in_a_tip_or_a_fixed_word() {
    assert_eq!(
        selectors_with("text-overflow: ellipsis"),
        [
            "[data-agent-name] [data-facts]",
            "[data-crumb][aria-current=\"page\"]",
            "[data-jump] > span",
            "[data-menu-words]",
            "[data-modal=\"palette\"] [data-detail]",
            "[data-region-head] h3",
            "[data-row-menu] [data-btn]",
            "[data-stashed] > span",
            "[data-tab] [role=\"tab\"]",
            "[data-title]",
            "[data-wearer-line]",
        ]
    );
}

#[test]
fn only_what_sits_inside_a_rounded_frame_or_along_the_windows_squares_its_corners() {
    assert_eq!(
        selectors_with("border-radius: 0;"),
        ["[data-due-bar] [data-view=\"timeLeft\"]", "[data-foot]", "[data-own=\"drawn\"] > [data-view=\"card\"]", "[data-own=\"plan\"] [role=\"grid\"]",]
    );
}
