//! Shell text as the rules judge it: split into the links of a chain (quotes respected), with
//! harmless redirections dropped, and the glob patterns rules are written in.

const SEPARATORS: [&str; 7] = ["&&", "||", ";", "|", "&", "\r\n", "\n"];

/// Whether `pattern` matches all of `subject`: `*` is any text, every other character itself.
pub fn glob(pattern: &str, subject: &str) -> bool {
    let parts: Vec<&str> = pattern.split('*').collect();
    let [first, middle @ .., last] = parts.as_slice() else { return pattern == subject };
    let Some(mut rest) = subject.strip_prefix(first) else { return false };
    for part in middle {
        match rest.find(part) {
            Some(at) => rest = &rest[at + part.len()..],
            None => return false,
        }
    }
    rest.len() >= last.len() && rest.ends_with(last)
}

/// The end of a harmless redirection starting at `at` (`2>&1`, `>/dev/null`, `&>/dev/null`), if one does.
fn harmless_at(text: &str, at: usize) -> Option<usize> {
    let rest = &text[at..];
    let spaced = rest.len() - rest.trim_start().len();
    let body = &rest[spaced..];
    let digits = |s: &str| s.len() - s.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    let after_fd = &body[digits(body)..];
    if let Some(target) = after_fd.strip_prefix(">&") {
        let n = digits(target);
        return (n > 0).then(|| at + rest.len() - target.len() + n);
    }
    let unamped = body.strip_prefix('&').unwrap_or(body);
    let redirect = unamped[digits(unamped)..].strip_prefix('>')?;
    let null = redirect.trim_start().strip_prefix("/dev/null")?;
    Some(at + rest.len() - null.len())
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
/// apart (a quote spanning a line, ANSI-C quoting, an unclosed quote).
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
        if quote.is_none() && rest.starts_with("$'") {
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

/// The links of a shell chain, each with its spacing collapsed; never empty.
pub fn links(command: &str) -> Vec<String> {
    let bare = without_harmless(command);
    let pieces = unquoted_pieces(&bare).unwrap_or_else(|| every_piece(&bare));
    let links: Vec<String> = pieces.iter().map(|piece| piece.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|link| !link.is_empty()).collect();
    if links.is_empty() { vec![String::new()] } else { links }
}

/// Whether a link substitutes or redirects, which no pattern can vouch for.
pub fn unvouchable(link: &str) -> bool {
    ["$(", "`", "<(", ">(", ">"].iter().any(|mark| link.contains(mark))
}
