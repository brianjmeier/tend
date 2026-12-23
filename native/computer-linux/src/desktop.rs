//! Whether Tend can keep its promises on this desktop, and in words for a person why not.

use std::env::var;

use x11rb::connection::Connection;
use x11rb::protocol::randr::ConnectionExt as _;
use x11rb::protocol::xproto::{AtomEnum, ConnectionExt as _};
use x11rb::rust_connection::RustConnection;

/// The window managers each promise was tried on: the name each gives itself, and the desktop a person knows it from.
const TRIED: &[(&str, &str)] = &[("Xfwm4", "Xfce"), ("Mutter", "Mutter"), ("Openbox", "Openbox"), ("i3", "i3")];

const NOBODY: &str = "Nobody is signed in to a desktop on this Linux computer, so there are no windows to see or use.";

const WAYLAND: &str = "This Linux desktop runs on Wayland, which lets no program check which window takes a key before it is sent. Tend could not promise that only allowed apps are used, so nothing was seen or done. The person can sign out and choose an X11 session, often called Xorg, if the sign-in screen lists one. Most new computers list none, and computer use does not work on those yet.";

const NO_TREE: &str = "The accessibility service of this Linux desktop (AT-SPI) did not answer, so Tend cannot tell what is in a window, and nothing was seen or done. The person can turn accessibility on in the desktop's settings, then sign out and in again.";

const OLD: &str = "The X server of this Linux desktop is too old to tell the person's own keys from a program's, so nothing was seen or done. The person can update this computer.";

fn untried(manager: &str) -> String {
    let which = if manager.is_empty() { "a window manager that does not give its name".to_owned() } else { format!("the window manager {manager}") };
    format!(
        "This Linux desktop uses {which}, on which Tend cannot promise yet that only allowed apps are used, so nothing was seen or done. The person can sign in to a desktop where it works, which is an X11 session of {}.",
        listed(&TRIED.iter().map(|(_, desktop)| *desktop).collect::<Vec<_>>())
    )
}

fn listed(names: &[&str]) -> String {
    match names.split_last() {
        Some((last, [])) => (*last).to_owned(),
        Some((last, rest)) => format!("{} or {last}", rest.join(", ")),
        None => String::new(),
    }
}

/// An X server that Wayland runs for older apps sees only those.
fn is_inside_wayland(x: &RustConnection, root: u32) -> bool {
    let named = x.query_extension(b"XWAYLAND").ok().and_then(|asked| asked.reply().ok()).is_some_and(|told| told.present);
    named
        || x.randr_get_screen_resources_current(root).ok().and_then(|asked| asked.reply().ok()).is_some_and(|screens| {
            screens.outputs.iter().any(|output| {
                let told = x.randr_get_output_info(*output, screens.config_timestamp).ok().and_then(|asked| asked.reply().ok());
                told.is_some_and(|told| told.name.starts_with(b"XWAYLAND"))
            })
        })
}

fn manager(x: &RustConnection, root: u32) -> Option<String> {
    let atom = |name: &[u8]| Some(x.intern_atom(false, name).ok()?.reply().ok()?.atom);
    let check = atom(b"_NET_SUPPORTING_WM_CHECK")?;
    let window = x.get_property(false, root, check, AtomEnum::WINDOW, 0, 1).ok()?.reply().ok()?.value32()?.next()?;
    let name = x.get_property(false, window, atom(b"_NET_WM_NAME")?, AtomEnum::ANY, 0, 256).ok()?.reply().ok()?.value;
    Some(String::from_utf8_lossy(&name).trim_end_matches('\0').to_owned())
}

/// Why nothing may be seen or typed on this X server, or None.
pub fn refused_by(x: &RustConnection, root: u32) -> Option<String> {
    if is_inside_wayland(x, root) {
        return Some(WAYLAND.to_owned());
    }
    let manager = manager(x, root).unwrap_or_default();
    (!TRIED.iter().any(|(name, _)| *name == manager)).then(|| untried(&manager))
}

/// Why nothing may be seen or done on this desktop, or None.
pub fn refusal() -> Option<String> {
    let is_set = |name: &str| var(name).is_ok_and(|value| !value.is_empty());
    if is_set("WAYLAND_DISPLAY") || var("XDG_SESSION_TYPE").is_ok_and(|kind| kind == "wayland") {
        return Some(WAYLAND.to_owned());
    }
    if !is_set("DISPLAY") {
        return Some(NOBODY.to_owned());
    }
    let Ok((x, screen)) = x11rb::connect(None) else { return Some(NOBODY.to_owned()) };
    let root = x.setup().roots[screen].root;
    refused_by(&x, root)
        .or_else(|| crate::hand::tells_hands().is_err().then(|| OLD.to_owned()))
        .or_else(|| crate::focus::Tree::open().is_none().then(|| NO_TREE.to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn on_wayland_nobody_is_sent_to_look_for_what_is_not_there() {
        assert!(WAYLAND.ends_with("Most new computers list none, and computer use does not work on those yet."));
    }

    #[test]
    fn a_refusal_names_the_window_manager_and_what_works() {
        let said = untried("KWin");
        assert!(said.contains("the window manager KWin"));
        assert!(said.contains("an X11 session of Xfce, Mutter, Openbox or i3."));
        assert!(untried("").contains("does not give its name"));
    }
}
