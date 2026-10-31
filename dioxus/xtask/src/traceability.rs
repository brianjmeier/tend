//! `cargo xtask traceability [<module>...]`: every Must keep and Test bullet of a module card maps
//! to a named test. A test claims a bullet with a comment right above it:
//!
//! ```text
//! // traces: C2 keep "an at-time renders on the person's clock"
//! #[test]
//! fn an_at_time_renders_on_the_persons_clock() { … }
//! ```
//!
//! The quoted words are part of the bullet (backticks and spacing aside). `not` claims a Must not
//! migrate line; those are listed but never orphans.

use std::collections::BTreeSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    Keep,
    Test,
    Not,
}

impl Kind {
    fn of(word: &str) -> Option<Kind> {
        match word {
            "keep" => Some(Kind::Keep),
            "test" => Some(Kind::Test),
            "not" => Some(Kind::Not),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bullet {
    pub module: String,
    pub kind: Kind,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Trace {
    pub module: String,
    pub kind: Kind,
    pub words: String,
    pub test: String,
    pub at: String,
}

fn plain(text: &str) -> String {
    text.replace('`', "").replace("\\\"", "\"").split_whitespace().collect::<Vec<_>>().join(" ")
}

const BULLETS: [(&str, Kind); 3] = [("- Must keep: ", Kind::Keep), ("- Test: ", Kind::Test), ("- Must not migrate: ", Kind::Not)];

/// The module a card's heading names: `#### C2 ...` heads C2's card.
fn card_of(line: &str) -> Option<&str> {
    line.strip_prefix("#### ")?.split_whitespace().next()
}

/// Every module `modules.md` has a card for.
pub fn modules(cards: &str) -> BTreeSet<&str> {
    cards.lines().filter_map(card_of).collect()
}

/// The bullets of every module card in `modules.md`.
pub fn bullets(cards: &str) -> Vec<Bullet> {
    let mut found = Vec::new();
    let mut module: Option<String> = None;
    for line in cards.lines() {
        if line.starts_with("#### ") {
            module = card_of(line).map(str::to_owned);
        } else if line.starts_with("## ") || line.starts_with("### ") {
            module = None;
        } else if let Some(module) = &module {
            let bullet = BULLETS.iter().find_map(|(prefix, kind)| line.strip_prefix(prefix).map(|text| (*kind, text)));
            found.extend(bullet.map(|(kind, text)| Bullet { module: module.clone(), kind, text: plain(text) }));
        }
    }
    found
}

/// The words between a trace's outer quotes, which may hold escaped quotes of the bullet.
fn quoted(words: &str) -> Option<&str> {
    words.trim().strip_prefix('"')?.strip_suffix('"')
}

const MARK: &str = "// traces: ";

/// The test right below line `n`: the `fn` after its attributes and comments, when one of them is
/// a test attribute.
fn test_below(lines: &[&str], n: usize) -> Option<String> {
    let below: Vec<&str> = lines[n + 1..].iter().map(|line| line.trim_start()).filter(|line| !line.is_empty()).collect();
    let attributes = below.iter().take_while(|line| line.starts_with("#[") || line.starts_with("//"));
    let is_test = attributes.clone().any(|line| line.starts_with("#[test]") || line.starts_with("#[tokio::test"));
    let signature = below.get(attributes.count())?;
    let rest = signature.strip_prefix("fn ").or_else(|| signature.strip_prefix("async fn "))?;
    is_test.then(|| rest.split(|c: char| !(c.is_alphanumeric() || c == '_')).next().unwrap_or_default().to_owned())
}

fn trace_at(file: &str, lines: &[&str], n: usize, claim: &str) -> Result<Trace, String> {
    let at = format!("{file}:{}", n + 1);
    let mut parts = claim.splitn(3, ' ');
    let (Some(module), Some(kind), Some(words)) = (parts.next(), parts.next().and_then(Kind::of), parts.next().and_then(quoted)) else {
        return Err(format!("{at}: write `{MARK}<module> keep|test|not \"<words of the bullet>\"`"));
    };
    match test_below(lines, n) {
        Some(test) => Ok(Trace { module: module.to_owned(), kind, words: plain(words), test, at }),
        None => Err(format!("{at}: a trace must sit right above a #[test] fn")),
    }
}

/// The traces in one source file. A trace that is not right above a test is an error.
pub fn traces(file: &str, text: &str) -> (Vec<Trace>, Vec<String>) {
    let lines: Vec<&str> = text.lines().collect();
    let claims = lines.iter().enumerate().filter_map(|(n, line)| line.trim_start().strip_prefix(MARK).map(|claim| (n, claim)));
    let (mut found, mut errors) = (Vec::new(), Vec::new());
    for (n, claim) in claims {
        match trace_at(file, &lines, n, claim) {
            Ok(trace) => found.push(trace),
            Err(error) => errors.push(error),
        }
    }
    (found, errors)
}

#[derive(Debug, Default)]
pub struct Report {
    /// Each checked bullet and the tests that claim it.
    pub map: Vec<(Bullet, Vec<String>)>,
    pub orphans: Vec<Bullet>,
    pub errors: Vec<String>,
}

/// Checks `modules`, their bullets and the traces that name them, or every module some test
/// traces when `modules` is empty.
pub fn check(cards: &[Bullet], traces: &[Trace], modules: &[String]) -> Report {
    let mut report = Report::default();
    let checked: BTreeSet<&str> =
        if modules.is_empty() { traces.iter().map(|t| t.module.as_str()).collect() } else { modules.iter().map(String::as_str).collect() };
    for trace in traces.iter().filter(|t| checked.contains(t.module.as_str())) {
        let matching = cards.iter().filter(|b| b.module == trace.module && b.kind == trace.kind && b.text.contains(&trace.words)).count();
        if matching != 1 {
            let how = if matching == 0 { "no" } else { "more than one" };
            report.errors.push(format!("{}: {how} {:?} bullet of {} contains \"{}\"", trace.at, trace.kind, trace.module, trace.words));
        }
    }
    for bullet in cards.iter().filter(|b| checked.contains(b.module.as_str())) {
        let tests: Vec<String> =
            traces.iter().filter(|t| t.module == bullet.module && t.kind == bullet.kind && bullet.text.contains(&t.words)).map(|t| t.test.clone()).collect();
        if tests.is_empty() && bullet.kind != Kind::Not {
            report.orphans.push(bullet.clone());
        }
        report.map.push((bullet.clone(), tests));
    }
    report
}
