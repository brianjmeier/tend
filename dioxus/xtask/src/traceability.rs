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

/// The bullets of every module card in `modules.md`.
pub fn bullets(cards: &str) -> Vec<Bullet> {
    let mut found = Vec::new();
    let mut module: Option<String> = None;
    for line in cards.lines() {
        if let Some(heading) = line.strip_prefix("#### ") {
            module = heading.split_whitespace().next().map(str::to_owned);
            continue;
        }
        if line.starts_with("## ") || line.starts_with("### ") {
            module = None;
            continue;
        }
        let Some(module) = &module else { continue };
        let kinds = [("- Must keep: ", Kind::Keep), ("- Test: ", Kind::Test), ("- Must not migrate: ", Kind::Not)];
        for (prefix, kind) in kinds {
            if let Some(text) = line.strip_prefix(prefix) {
                found.push(Bullet { module: module.clone(), kind, text: plain(text) });
            }
        }
    }
    found
}

/// The words between a trace's outer quotes, which may hold escaped quotes of the bullet.
fn quoted(words: &str) -> Option<&str> {
    words.trim().strip_prefix('"')?.strip_suffix('"')
}

/// The traces in one source file. A trace that is not right above a test is an error.
pub fn traces(file: &str, text: &str) -> (Vec<Trace>, Vec<String>) {
    let (mut found, mut errors) = (Vec::new(), Vec::new());
    let lines: Vec<&str> = text.lines().collect();
    for (n, line) in lines.iter().enumerate() {
        let Some(claim) = line.trim_start().strip_prefix("// traces: ") else { continue };
        let at = format!("{file}:{}", n + 1);
        let mut parts = claim.splitn(3, ' ');
        let (Some(module), Some(kind), Some(words)) = (parts.next(), parts.next().and_then(Kind::of), parts.next().and_then(quoted)) else {
            errors.push(format!("{at}: write `// traces: <module> keep|test|not \"<words of the bullet>\"`"));
            continue;
        };
        let mut is_test = false;
        let mut name = None;
        for next in &lines[n + 1..] {
            let next = next.trim_start();
            if next.starts_with("#[test]") || next.starts_with("#[tokio::test") {
                is_test = true;
            } else if let Some(rest) = next.strip_prefix("fn ").or_else(|| next.strip_prefix("async fn ")) {
                name = rest.split(|c: char| !(c.is_alphanumeric() || c == '_')).next().map(str::to_owned);
                break;
            } else if !(next.is_empty() || next.starts_with("//") || next.starts_with("#[")) {
                break;
            }
        }
        match (is_test, name) {
            (true, Some(test)) => found.push(Trace { module: module.to_owned(), kind, words: plain(words), test, at }),
            _ => errors.push(format!("{at}: a trace must sit right above a #[test] fn")),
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

/// Checks `modules`, or every module some test traces when `modules` is empty.
pub fn check(cards: &[Bullet], traces: &[Trace], modules: &[String]) -> Report {
    let mut report = Report::default();
    for trace in traces {
        let matching = cards.iter().filter(|b| b.module == trace.module && b.kind == trace.kind && b.text.contains(&trace.words)).count();
        if matching != 1 {
            let how = if matching == 0 { "no" } else { "more than one" };
            report.errors.push(format!("{}: {how} {:?} bullet of {} contains \"{}\"", trace.at, trace.kind, trace.module, trace.words));
        }
    }
    let checked: BTreeSet<&str> =
        if modules.is_empty() { traces.iter().map(|t| t.module.as_str()).collect() } else { modules.iter().map(String::as_str).collect() };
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
