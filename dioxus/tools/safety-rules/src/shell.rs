//! Shell text as the rules judge it: split into the links of a chain (quotes respected), with
//! harmless redirections dropped, and the glob patterns rules are written in.

const SEPARATORS: [&str; 7] = ["&&", "||", ";", "|", "&", "\r\n", "\n"];

/// What TS's `\s` matches.
fn is_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

/// Whether `pattern` matches all of `subject`: `*` is any text within one line, as TS's `.*` is,
/// every other character itself.
pub fn glob(pattern: &str, subject: &str) -> bool {
    let pattern: Vec<char> = pattern.chars().collect();
    let mut row = vec![false; pattern.len() + 1];
    row[0] = true;
    for (j, p) in pattern.iter().enumerate() {
        row[j + 1] = row[j] && *p == '*';
    }
    for c in subject.chars() {
        let mut next = vec![false; row.len()];
        for (j, p) in pattern.iter().enumerate() {
            next[j + 1] = match p {
                '*' => next[j] || (row[j + 1] && !matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')),
                p => row[j] && *p == c,
            };
        }
        row = next;
    }
    row.last().copied().unwrap_or(false)
}

/// `link` with its quoting gone, as the words the shell runs read: an absolute deny cannot be quoted
/// around.
pub fn unquoted(link: &str) -> String {
    link.chars().filter(|c| !matches!(c, '\'' | '"' | '\\')).collect()
}

/// The end of a harmless redirection starting at `at` (`2>&1`, `>/dev/null`, `&>/dev/null`), if one
/// does. It is harmless only as a whole word: what follows must end the word as the shell ends it.
fn harmless_at(text: &str, at: usize) -> Option<usize> {
    let body = text[at..].trim_start_matches(is_space);
    let digits = |s: &str| s.len() - s.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    let after_fd = &body[digits(body)..];
    let tail = match after_fd.strip_prefix(">&") {
        Some(target) if digits(target) > 0 => &target[digits(target)..],
        Some(_) => return None,
        None => {
            let unamped = body.strip_prefix('&').unwrap_or(body);
            unamped[digits(unamped)..].strip_prefix('>')?.trim_start_matches(is_space).strip_prefix("/dev/null")?
        }
    };
    (tail.is_empty() || tail.starts_with([' ', '\t', '\n', ';', '|', '&', '(', ')', '<', '>'])).then_some(text.len() - tail.len())
}

fn without_harmless(text: &str) -> String {
    let mut kept = String::with_capacity(text.len());
    let mut at = 0;
    while at < text.len() {
        match harmless_at(text, at) {
            Some(end) => at = end,
            None => {
                let c = text[at..].chars().next().unwrap_or(' ');
                kept.push(c);
                at += c.len_utf8();
            }
        }
    }
    kept
}

/// The pieces between unquoted separators; `None` when quoting cannot be trusted to keep them
/// apart (a quote spanning a line, ANSI-C or locale quoting, an unclosed quote).
fn unquoted_pieces(command: &str) -> Option<Vec<String>> {
    let mut pieces = Vec::new();
    let mut piece = String::new();
    let mut quote: Option<char> = None;
    let mut at = 0;
    while let Some(c) = command[at..].chars().next() {
        let rest = &command[at..];
        if quote.is_some() && (rest.starts_with(['\r', '\n']) || rest.starts_with("\\\n") || rest.starts_with("\\\r")) {
            return None;
        }
        if quote.is_none() && (rest.starts_with("$'") || rest.starts_with("$\"")) {
            return None;
        }
        let mut step = c.len_utf8();
        match (quote, c) {
            (Some('\''), _) => {
                piece.push(c);
                if c == '\'' {
                    quote = None;
                }
            }
            (_, '\\') if rest.len() > 1 => {
                let next = rest[1..].chars().next().unwrap_or(' ');
                piece.push(c);
                piece.push(next);
                step += next.len_utf8();
            }
            (Some(_), _) => {
                piece.push(c);
                if c == '"' {
                    quote = None;
                }
            }
            (None, '\'' | '"') => {
                quote = Some(c);
                piece.push(c);
            }
            (None, _) => match SEPARATORS.iter().find(|sep| rest.starts_with(**sep)) {
                Some(sep) => {
                    pieces.push(std::mem::take(&mut piece));
                    step = sep.len();
                }
                None => piece.push(c),
            },
        }
        at += step;
    }
    if quote.is_some() {
        return None;
    }
    pieces.push(piece);
    Some(pieces)
}

/// Splits on every separator, quotes or not.
fn every_piece(command: &str) -> Vec<String> {
    let mut pieces = vec![String::new()];
    let mut at = 0;
    while let Some(c) = command[at..].chars().next() {
        match SEPARATORS.iter().find(|sep| command[at..].starts_with(**sep)) {
            Some(sep) => {
                pieces.push(String::new());
                at += sep.len();
            }
            None => {
                if let Some(piece) = pieces.last_mut() {
                    piece.push(c);
                }
                at += c.len_utf8();
            }
        }
    }
    pieces
}

/// The links of a shell chain, each with its spacing collapsed, and only what the shell splits on
/// counting as spacing; never empty.
pub fn links(command: &str) -> Vec<String> {
    let bare = without_harmless(command);
    let pieces = unquoted_pieces(&bare).unwrap_or_else(|| every_piece(&bare));
    let links: Vec<String> = pieces
        .iter()
        .map(|piece| piece.split([' ', '\t', '\r', '\n']).filter(|word| !word.is_empty()).collect::<Vec<_>>().join(" "))
        .filter(|link| !link.is_empty())
        .collect();
    if links.is_empty() { vec![String::new()] } else { links }
}

/// Whether a link substitutes, redirects, or spells its words so that only the shell knows what they
/// read as, which no pattern can vouch for.
pub fn unvouchable(link: &str) -> bool {
    ["$(", "`", "<(", ">(", ">"].iter().any(|mark| link.contains(mark)) || respelled(link)
}

/// A character that means only itself to the shell, outside quotes. `~` is here because it stands
/// for a home, which a pattern reads, and refs and paths are full of it.
fn plain(c: char) -> bool {
    c.is_ascii_alphanumeric() || "_-./,:=+@%~ \t".contains(c)
}

/// Whether the shell may make other words of `link`, which fails closed: outside quotes that wrap a
/// whole word, only plain characters read as themselves. Inside single quotes nothing is expanded;
/// inside double quotes a variable still is. A quote left open reads as nothing.
fn respelled(link: &str) -> bool {
    let mut quote: Option<char> = None;
    let mut word_starts = true;
    let mut chars = link.chars().peekable();
    while let Some(c) = chars.next() {
        let next = chars.peek().copied();
        match (quote, c) {
            (Some(open), c) if c == open => {
                if next.is_some_and(|next| !is_space(next)) {
                    return true;
                }
                quote = None;
            }
            (Some('"'), '$') if next.is_some_and(|next| next.is_alphanumeric() || "_{@*#?!-".contains(next)) => return true,
            (Some('"'), '\\') if matches!(next, Some('\n' | '\r')) => return true,
            (Some('"'), '\\') => {
                chars.next();
            }
            (Some(_), _) => {}
            (None, '\'' | '"') if !word_starts => return true,
            (None, '\'' | '"') => quote = Some(c),
            (None, c) if !plain(c) => return true,
            (None, _) => {}
        }
        word_starts = quote.is_none() && is_space(c);
    }
    quote.is_some()
}
