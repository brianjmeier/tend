//! Tend's voice on a PR (R-278, f3d0249912, ec48b128ba): one leaf on the progress comment's first
//! line, a loading phrase that moves on with each edit while the work runs, and one closing line on
//! a finished comment or a posted review, each picked from the comment itself so it reads the same
//! every time it is written.

const LOADING_PHRASES: [&str; 12] = [
    "turning over the diff",
    "following the threads",
    "listening to the tests",
    "tracing the roots",
    "reading between the lines",
    "walking the paths",
    "sifting through the changes",
    "watching the checks settle",
    "raking through the commits",
    "looking under the leaves",
    "following the grain",
    "turning the soil",
];
const CLOSING_VERBS: [&str; 14] =
    ["drift", "wander", "float", "blow", "rustle", "flutter", "tumble", "sway", "scatter", "whirl", "twirl", "glide", "spin", "sail"];
const SIGN_OFFS: [&str; 5] = ["༄🍃", "༄🍂🍃", "🍃༄🍂", "༄˖°🍂", "༄🍃🍂"];

/// How the work a progress comment showed ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Ending {
    Done,
    Waiting,
    Stopped,
}

impl Ending {
    /// The ending a report's outcome names: a question waits on the person, a block or a failure
    /// stopped, anything else is done.
    pub(crate) fn of(outcome: &str) -> Ending {
        match outcome {
            "question" => Ending::Waiting,
            "blocked" | "failed" => Ending::Stopped,
            _ => Ending::Done,
        }
    }
}

fn seed(text: &str) -> usize {
    let hash = text.chars().fold(2_166_136_261_u32, |hash, char| (hash ^ u32::from(char)).wrapping_mul(16_777_619));
    usize::try_from(hash).unwrap_or_default()
}

fn pick<'a>(from: &[&'a str], at: usize) -> &'a str {
    from[at % from.len()]
}

/// A line an agent wrote, as the comment shows it: an HTML comment in its words shows as text, so
/// no line can carry a hidden marker (d7b7ab1e28).
pub(crate) fn shown(line: &str) -> String {
    line.replace('<', "&lt;")
}

/// The first line of a running comment, its phrase picked from the comment `of` and its edit.
pub(crate) fn running(of: &str, edit: usize) -> String {
    format!("🌱 Tend is {}", pick(&LOADING_PHRASES, seed(of).wrapping_add(edit)))
}

/// The first line of a finished comment.
pub(crate) fn finished(ending: Ending) -> &'static str {
    match ending {
        Ending::Done => "🌿 Tend is done here",
        Ending::Waiting => "☘️ Tend is waiting on the person",
        Ending::Stopped => "🍂 Tend stopped here",
    }
}

/// The goodbye a finished comment `of` ends with, the same each time it is written.
pub(crate) fn closing(of: &str) -> String {
    format!("Bye for now, I'll {} away {}", pick(&CLOSING_VERBS, seed(&format!("{of}:away"))), pick(&SIGN_OFFS, seed(of)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_running_phrase_moves_on_with_each_edit_and_reads_the_same_for_the_same_edit() {
        assert_eq!(running("a", 3), running("a", 3));
        for edit in 0..30 {
            assert_ne!(running("a", edit), running("a", edit + 1));
        }
    }

    #[test]
    fn two_comments_close_with_their_own_words() {
        let closings: std::collections::BTreeSet<String> = (0..8).map(|n| closing(&format!("o/r#{n}"))).collect();
        assert!(closings.len() > 1, "{closings:?}");
        assert_eq!(closing("o/r#7"), closing("o/r#7"));
    }
}
