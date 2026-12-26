//! Which desktop the person is signed in to, what their session gives its programs, and whether Tend can keep its promises there, or in words for a person why not.

use std::collections::BTreeMap;
use std::env::var;
use std::os::unix::process::CommandExt;

use gtk::gio::{BusType, Cancellable, DBusCallFlags, bus_get_sync};
use gtk::glib::variant::ToVariant;
use x11rb::connection::Connection;
use x11rb::protocol::randr::ConnectionExt as _;
use x11rb::protocol::xproto::{AtomEnum, ConnectionExt as _};
use x11rb::rust_connection::RustConnection;

type Names = BTreeMap<String, String>;

/// What leads a program to a desktop.
const LEADS: &[&str] = &["DISPLAY", "XAUTHORITY", "WAYLAND_DISPLAY", "XDG_SESSION_TYPE"];
/// What leads it to the other programs of the person's.
const BUSES: &[&str] = &["XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"];

/// How the names begin by which a session tells its programs how large to draw, in which language and look, by which input method
/// the person types, and where settings are kept. XDG_ has the number of the session too, which is another each time the person signs in.
const SETTINGS: &[&str] = &["GDK_", "GTK_", "QT_", "SDL_", "XCURSOR_", "XMODIFIERS", "LANG", "LC_", "XDG_", "DESKTOP_SESSION"];

const SYSTEMD_MS: i32 = 1_000;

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

fn names<'a>(pairs: impl Iterator<Item = &'a str>) -> Names {
    pairs.filter_map(|pair| pair.split_once('=')).filter(|(_, value)| !value.is_empty()).map(|(name, value)| (name.to_owned(), value.to_owned())).collect()
}

fn own() -> Names {
    LEADS.iter().chain(BUSES).filter_map(|name| Some(((*name).to_owned(), var(name).ok().filter(|value| !value.is_empty())?))).collect()
}

/// What systemd gives the programs it starts for the person from now on. A session tells it its desktop when the person signs in.
fn systemds() -> Names {
    let read = || -> Option<Vec<String>> {
        // Of 300 questions to systemd's own socket 25 got no answer, and of as many over the person's bus none went without.
        let bus = bus_get_sync(BusType::Session, Cancellable::NONE).ok()?;
        let asked = ("org.freedesktop.systemd1.Manager", "Environment").to_variant();
        let told = bus.call_sync(Some("org.freedesktop.systemd1"), "/org/freedesktop/systemd1", "org.freedesktop.DBus.Properties", "Get", Some(&asked), None, DBusCallFlags::NONE, SYSTEMD_MS, Cancellable::NONE);
        told.ok()?.child_value(0).as_variant()?.get()
    };
    names(read().unwrap_or_default().iter().map(String::as_str))
}

/// What this program is to start with instead, or None when systemd knows of no other desktop.
fn leads(own: &Names, systemds: &Names) -> Option<Names> {
    let is_lead = |name: &String| LEADS.contains(&name.as_str());
    let is_known = |name: &String| is_lead(name) || BUSES.contains(&name.as_str());
    let mut then: Names = own.iter().filter(|(name, _)| !is_lead(name)).map(|(name, value)| (name.clone(), value.clone())).collect();
    then.extend(systemds.iter().filter(|(name, _)| is_known(name)).map(|(name, value)| (name.clone(), value.clone())));
    (then.keys().any(is_lead) && then != *own).then_some(then)
}

/// Goes on as a program of the person's session as it is now. The daemon has one that systemd started before anybody signed in, and
/// keeps an older one when the person signs out and in again. A desktop that this program was started in stays its own as long as it answers.
pub fn finds() {
    if x11rb::connect(None).is_ok() {
        return;
    }
    if let Some(then) = leads(&own(), &systemds()) {
        let mut again = std::process::Command::new("/proc/self/exe");
        for name in LEADS {
            again.env_remove(name);
        }
        // It comes back only when it could not start, and then the desktop is refused below.
        let _ = again.envs(then).exec();
    }
}

fn settings(environ: &[u8]) -> Names {
    let mut told = names(environ.split(|byte| *byte == 0).filter_map(|pair| std::str::from_utf8(pair).ok()));
    told.retain(|name, _| SETTINGS.iter().any(|begins| name.starts_with(begins)));
    told
}

/// What an app that the person opens on this desktop starts with, as far as it tells how to look and type. Their window manager got the same.
pub fn session(manager: Option<u32>) -> Names {
    let environ = manager.and_then(|pid| std::fs::read(format!("/proc/{pid}/environ")).ok());
    let mut session = settings(&environ.unwrap_or_default());
    session.extend(own());
    session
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

    const DAEMONS: &[&str] = &["XDG_RUNTIME_DIR=/run/user/1000", "DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus"];
    const SIGNED_IN: &[&str] = &["DISPLAY=:0", "XAUTHORITY=/home/pat/.Xauthority", "PATH=/usr/bin"];

    fn of(parts: &[&[&str]]) -> Names {
        names(parts.iter().flat_map(|part| part.iter().copied()))
    }

    #[test]
    fn a_daemon_older_than_the_session_is_led_to_the_desktop_that_systemd_knows_by_now() {
        let then = leads(&of(&[DAEMONS]), &of(&[DAEMONS, SIGNED_IN]));
        assert_eq!(then, Some(of(&[DAEMONS, &SIGNED_IN[..2]])));
    }

    #[test]
    fn nothing_of_the_session_before_leads_anywhere() {
        let before = of(&[DAEMONS, &["DISPLAY=:0", "XAUTHORITY=/run/user/1000/.wayland-auth", "WAYLAND_DISPLAY=wayland-0", "XDG_SESSION_TYPE=wayland"]]);
        assert_eq!(leads(&before, &of(&[&["DISPLAY=:1"]])), Some(of(&[DAEMONS, &["DISPLAY=:1"]])));
    }

    #[test]
    fn it_does_not_start_again_for_nothing() {
        let own = of(&[DAEMONS, &SIGNED_IN[..2]]);
        assert_eq!(leads(&own, &of(&[DAEMONS, SIGNED_IN])), None);
        assert_eq!(leads(&own, &Names::new()), None);
        assert_eq!(leads(&of(&[DAEMONS]), &of(&[DAEMONS])), None);
    }

    #[test]
    fn an_app_gets_the_sessions_scale_language_and_input_method_and_no_more_than_such() {
        let given = ["GDK_SCALE=2", "QT_SCALE_FACTOR=1.5", "XMODIFIERS=@im=ibus", "GTK_IM_MODULE=ibus", "LANGUAGE=de", "LC_TIME=de_DE.UTF-8", "XDG_SESSION_ID=3"];
        let kept = ["LANG=", "PATH=/home/pat/bin", "LD_PRELOAD=/home/pat/x.so", "SOME_TOKEN=secret", "CUA_DRIVER_FAST_PATH=off"];
        let environ = [given.as_slice(), kept.as_slice()].concat().join("\0");
        assert_eq!(settings(environ.as_bytes()), of(&[&given]));
    }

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
