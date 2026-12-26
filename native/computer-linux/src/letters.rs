//! Whether a field shows what it holds. GTK 4 gives the letters of a hidden one to whoever asks, and calls it an ordinary field.
//! It draws dots there all the same, and tells what it draws as well. So a field is hidden when the two differ.

use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Letters {
    /// It holds nothing, and then nothing tells a hidden field from an ordinary one.
    None,
    Open,
    Hidden,
}

/// What is known of a field by what it holds and what it draws. One that does not say both counts as hidden.
pub fn letters(holds: Option<&str>, drawn: Option<&str>) -> Letters {
    match (holds, drawn) {
        (Some(""), _) => Letters::None,
        (Some(holds), Some(drawn)) if holds == drawn => Letters::Open,
        _ => Letters::Hidden,
    }
}

/// How often a field is read while somebody types in it.
const TRIES: usize = 6;

/// The same for a field that is asked for the one and then for the other. The person can type a letter in between, and an ordinary field
/// would look like a hidden one. So it counts only once it holds the same before and after it says what it draws. One that never stands
/// still counts as hidden.
pub fn read(holds: impl Fn() -> Option<String>, drawn: impl Fn() -> Option<String>) -> Letters {
    let mut before = holds();
    for _ in 0..TRIES {
        let drawn = drawn();
        let after = holds();
        if after == before {
            return letters(after.as_deref(), drawn.as_deref());
        }
        before = after;
    }
    Letters::Hidden
}

/// GTK 4 only distinguishes an ordinary legacy entry from a masked one once the person or app has put text in it.
/// In particular, do not insert and undo a test letter. The app can act on that letter before it is removed.
pub fn may_write(letters: Letters) -> Result<(), &'static str> {
    match letters {
        Letters::Open => Ok(()),
        Letters::Hidden => Err("That field hides what it holds. Leave it to the person."),
        Letters::None => Err("This app cannot tell an empty password field from a plain one. Nothing was sent. Ask the person to start the plain field, then look again."),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_field_is_open_only_when_it_draws_what_it_holds() {
        assert_eq!(letters(Some("marigold"), Some("marigold")), Letters::Open);
        assert_eq!(letters(Some("marigold"), Some("\u{25cf}\u{25cf}\u{25cf}\u{25cf}\u{25cf}\u{25cf}\u{25cf}\u{25cf}")), Letters::Hidden);
        assert_eq!(letters(Some("m"), Some("\u{25cf}")), Letters::Hidden);
        // It can draw nothing at all, or not say it.
        assert_eq!(letters(Some("m"), Some("")), Letters::Hidden);
        assert_eq!(letters(Some("m"), None), Letters::Hidden);
        assert_eq!(letters(None, Some("m")), Letters::Hidden);
        // Emptied since the look, it says nothing of what stood there.
        assert_eq!(letters(Some(""), Some("")), Letters::None);
    }

    #[test]
    fn a_letter_typed_between_two_questions_does_not_make_a_field_hidden() {
        // The person types one letter after each of so many questions.
        let asked = |is_hidden: bool, letters: usize| {
            let nth = std::cell::Cell::new(0);
            let now = || {
                nth.set(nth.get() + 1);
                "marigold"[..(nth.get() - 1).min(letters)].to_owned()
            };
            read(|| Some(now()), || Some(if is_hidden { "\u{25cf}".repeat(now().chars().count()) } else { now() }))
        };
        assert_eq!(asked(false, 0), Letters::None);
        for letters in 1..8 {
            assert_eq!(asked(false, letters), Letters::Open, "{letters}");
            assert_eq!(asked(true, letters), Letters::Hidden, "{letters}");
        }
        assert_eq!(read(|| None, || Some("oat".to_owned())), Letters::Hidden);
        assert_eq!(read(|| Some("oat".to_owned()), || None), Letters::Hidden);
        let nth = std::cell::Cell::new(0);
        let never_still = || {
            nth.set(nth.get() + 1);
            Some(nth.get().to_string())
        };
        assert_eq!(read(never_still, || Some(String::new())), Letters::Hidden);
    }

    #[test]
    fn an_empty_field_never_gets_a_test_letter() {
        assert!(may_write(letters(Some(""), Some(""))).is_err());
        assert!(may_write(letters(Some(""), None)).is_err());
        assert!(may_write(letters(Some("o"), Some("•"))).is_err());
        assert!(may_write(letters(Some("o"), Some("o"))).is_ok());
    }
}
