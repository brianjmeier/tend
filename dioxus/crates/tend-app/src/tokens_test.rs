//! The drift test: `tailwind.css` holds the kit's token layer verbatim (the `@theme` block, the dark
//! block and the `@utility` voices) and the kit's font files byte for byte. Reading the kit's sheet
//! as text is not importing its code.

const KIT: &str = include_str!("../../../../packages/kit/src/design-system.css");
const APP: &str = include_str!("../tailwind.css");

/// The blocks the app copies, by the line that opens them at the top level.
fn copied(opener: &str) -> bool {
    opener.starts_with("@theme") || opener.starts_with(":root[data-appearance=\"dark\"]") || opener.starts_with("@utility")
}

/// Every line inside a copied block, with the block it sits in.
fn tokens(sheet: &str) -> Vec<(&str, &str)> {
    let (mut found, mut block, mut depth) = (Vec::new(), "", 0usize);
    for line in sheet.lines().map(str::trim).filter(|line| !line.is_empty()) {
        if depth == 0 && line.ends_with('{') {
            block = line.trim_end_matches('{').trim().trim_end_matches(" static");
        } else if depth > 0 && copied(block) && line != "}" {
            found.push((block, line));
        }
        depth = (depth + line.matches('{').count()).saturating_sub(line.matches('}').count());
    }
    found
}

/// The first token where `app` differs from `kit`, named by its block and its name.
fn drift(kit: &str, app: &str) -> Option<String> {
    let (kit, app) = (tokens(kit), tokens(app));
    let name = |(block, line): (&str, &str)| format!("{block} {}", line.split(':').next().unwrap_or(line));
    let first = kit.iter().zip(&app).find(|(kit, app)| kit != app);
    match first {
        Some((&kit, &app)) => Some(format!("{}: the kit has `{}`, tend-app has `{}`", name(kit), kit.1, app.1)),
        None if kit.len() > app.len() => Some(format!("{}: in the kit, missing from tend-app", name(kit[app.len()]))),
        None if app.len() > kit.len() => Some(format!("{}: in tend-app, not in the kit", name(app[kit.len()]))),
        None => None,
    }
}

#[test]
fn tokens_match_kit() {
    assert!(!tokens(KIT).is_empty());

    assert_eq!(drift(KIT, APP), None);
}

#[test]
fn a_changed_token_fails_naming_it_and_its_block() {
    let changed = APP.replacen("--color-ink: #f0ebf2;", "--color-ink: #ffffff;", 1);

    let found = drift(KIT, &changed);

    assert_eq!(
        found.as_deref(),
        Some(":root[data-appearance=\"dark\"] --color-ink: the kit has `--color-ink: #f0ebf2;`, tend-app has `--color-ink: #ffffff;`")
    );
}

#[test]
fn a_token_the_kit_added_fails_naming_it() {
    let added = KIT.replacen(
        "  --shadow-pop: 0 12px 32px rgb(0 0 0 / 50%), 0 0 0 1px rgb(240 235 242 / 11%);\n}",
        "  --shadow-pop: 0 12px 32px rgb(0 0 0 / 50%), 0 0 0 1px rgb(240 235 242 / 11%);\n  --color-new: #000000;\n}",
        1,
    );

    let found = drift(&added, APP);

    assert!(found.as_deref().is_some_and(|found| found.starts_with(":root[data-appearance=\"dark\"] --color-new: ")), "{found:?}");
}

#[test]
fn fonts_match_kit() {
    let kit_caveat: &[u8] = include_bytes!("../../../../packages/renderer/public/fonts/caveat-latin.woff2");
    let kit_geist: &[u8] = include_bytes!("../../../../packages/renderer/public/fonts/geist-latin.woff2");

    assert!(kit_caveat == include_bytes!("../assets/fonts/caveat-latin.woff2"), "caveat-latin.woff2 differs from the kit's");
    assert!(kit_geist == include_bytes!("../assets/fonts/geist-latin.woff2"), "geist-latin.woff2 differs from the kit's");
}
