//! Text that goes to GitHub: clipped to its limit at a character boundary, never refused for length.

/// The most characters a body Tend posts keeps; GitHub refuses one past 65 536.
pub const BODY_AT_MOST: usize = 65_000;

/// `text` cut to `at_most` characters, never inside one, saying how much was cut.
pub fn clip(text: &str, at_most: usize) -> String {
    match text.char_indices().nth(at_most) {
        None => text.to_owned(),
        Some((cut, _)) => format!("{}\n\n… ({} more characters cut)", &text[..cut], text[cut..].chars().count()),
    }
}

/// The last `at_most` characters of `text`, saying how much came before.
pub fn tail(text: &str, at_most: usize) -> String {
    let before = text.chars().count().saturating_sub(at_most);
    match text.char_indices().nth(before) {
        Some((cut, _)) if before > 0 => format!("… ({before} earlier characters cut)\n{}", &text[cut..]),
        _ => text.to_owned(),
    }
}
