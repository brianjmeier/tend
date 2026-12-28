#[cfg(desktop)]
use std::ffi::OsStr;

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
    if href.len() > LINK_BOUND {
        return "That link is too long to open".to_owned();
    }
    format!("{href:?} was not opened: only http, https and mailto links open in your browser")
}

#[cfg(desktop)]
pub fn open_outside(href: &str) -> Result<(), String> {
    if !openable(href) {
        return Err(link_refusal(href));
    }
    open_detached(href.as_ref(), |error| format!("{href} could not be handed to your browser: {error}"))
}

#[cfg(desktop)]
pub fn os_opener() -> &'static str {
    crate::platform::OS_OPENER
}

#[cfg(desktop)]
pub fn open_detached(argument: &OsStr, failed: impl FnOnce(std::io::Error) -> String) -> Result<(), String> {
    let mut opener = std::process::Command::new(os_opener()).arg(argument).spawn().map_err(failed)?;
    std::thread::spawn(move || {
        #[allow(clippy::let_underscore_must_use, reason = "reaping only; the opener's exit says nothing the page can act on")]
        let _ = opener.wait();
    });
    Ok(())
}
