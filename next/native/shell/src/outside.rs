const LINK_BOUND: usize = 8 * 1024;

pub fn openable(href: &str) -> bool {
    if href.len() > LINK_BOUND || href.chars().any(|character| character.is_whitespace() || character.is_control()) {
        return false;
    }
    if let Some(rest) = href.strip_prefix("https://").or_else(|| href.strip_prefix("http://")) {
        return !rest.is_empty() && !rest.starts_with(['/', '?', '#']);
    }
    href.strip_prefix("mailto:").is_some_and(|rest| !rest.is_empty())
}

pub fn link_refusal(href: &str) -> String {
    format!("{href:?} was not opened: only http, https and mailto links open in your browser")
}

pub fn open_outside(href: &str) -> Result<(), String> {
    if !openable(href) {
        return Err(link_refusal(href));
    }
    let mut opener = std::process::Command::new("/usr/bin/open")
        .arg(href)
        .spawn()
        .map_err(|error| format!("{href} could not be handed to your browser: {error}"))?;
    std::thread::spawn(move || {
        #[allow(clippy::let_underscore_must_use, reason = "reaping only; the opener's exit says nothing the page can act on")]
        let _ = opener.wait();
    });
    Ok(())
}
