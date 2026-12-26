//! Tells the person's own mouse and keyboard from what programs post, on X11.
//!
//! The X server names the device behind each raw event. What a program posts through XTEST comes from a
//! device the server marks as such, and the driver's own pointers carry its name.

use std::collections::HashMap;

use x11rb::connection::Connection;
use x11rb::protocol::Event;
use x11rb::protocol::xinput::{ConnectionExt as _, Device, DeviceType, EventMask, XIEventMask};
use x11rb::protocol::xproto::{ChangeWindowAttributesAux, ConnectionExt as _, EventMask as CoreMask, KeyButMask};
use x11rb::rust_connection::RustConnection;

const DRIVER: &[u8] = b"CUA";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Did {
    /// A program moved the pointer here.
    ProgramMoved(i32, i32),
    /// The person pressed the button they click with, or put a finger on the screen, here. Every press has a time of its own.
    Pressed { at: (i32, i32), time: u32 },
    /// The person pressed a key.
    Key,
    /// A window opened, moved or was raised.
    Restacked,
}

type Failed = Box<dyn std::error::Error>;

/// Connects, or says that this X server cannot tell a hand from a program.
pub fn tells_hands() -> Result<(RustConnection, u32), Failed> {
    let (x, screen) = x11rb::connect(None)?;
    let version = x.xinput_xi_query_version(2, 2)?.reply()?;
    if (version.major_version, version.minor_version) < (2, 2) {
        return Err("this X server is too old to name the device behind an event".into());
    }
    let root = x.setup().roots[screen].root;
    Ok((x, root))
}

fn is_hand(name: &[u8], is_xtest: bool) -> bool {
    !is_xtest && !name.starts_with(DRIVER)
}

/// Whether a device is one of a hand. `xtest` is the X server's mark on those that programs post through.
pub fn is_ones(x: &RustConnection, xtest: u32, device: u16) -> Result<bool, Failed> {
    let listed = x.xinput_xi_query_device(device)?.reply()?;
    let Some(info) = listed.infos.first() else { return Ok(false) };
    if matches!(info.type_, DeviceType::MASTER_POINTER | DeviceType::MASTER_KEYBOARD) {
        return Ok(false);
    }
    let mark = x.xinput_xi_get_property(device, false, xtest, 0, 0, 1)?.reply()?;
    Ok(is_hand(&info.name, mark.type_ != 0))
}

/// Tells what happens until the X server goes.
pub fn watch(tell: impl Fn(Did)) -> Result<(), Failed> {
    let (x, root) = tells_hands()?;
    let xtest = x.intern_atom(false, b"XTEST Device")?.reply()?.atom;
    // The server tells of these whatever program holds the mouse and the keyboard, as an open menu does.
    let raw = XIEventMask::RAW_MOTION | XIEventMask::RAW_KEY_PRESS | XIEventMask::RAW_BUTTON_PRESS | XIEventMask::RAW_TOUCH_BEGIN;
    x.xinput_xi_select_events(
        root,
        &[
            EventMask { deviceid: Device::ALL_MASTER.into(), mask: vec![raw] },
            EventMask { deviceid: Device::ALL.into(), mask: vec![XIEventMask::HIERARCHY] },
        ],
    )?
    .check()?;
    x.change_window_attributes(root, &ChangeWindowAttributesAux::new().event_mask(CoreMask::SUBSTRUCTURE_NOTIFY))?.check()?;
    let mut hands: HashMap<u16, bool> = HashMap::new();
    loop {
        let event = x.wait_for_event()?;
        let mut by_hand = |device: u16| *hands.entry(device).or_insert_with(|| is_ones(&x, xtest, device).unwrap_or(false));
        match event {
            Event::XinputRawMotion(moved) if !by_hand(moved.sourceid) => {
                // The driver's own pointers are not the one the person sees.
                let at = x.query_pointer(root)?.reply()?;
                tell(Did::ProgramMoved(at.root_x.into(), at.root_y.into()));
            }
            Event::XinputRawKeyPress(key) if by_hand(key.sourceid) => tell(Did::Key),
            Event::XinputRawButtonPress(press) if by_hand(press.sourceid) => {
                // Which button that is for a person who has them the other way round, only the pointer says.
                let now = x.query_pointer(root)?.reply()?;
                if now.mask.contains(KeyButMask::BUTTON1) {
                    tell(Did::Pressed { at: (now.root_x.into(), now.root_y.into()), time: press.time });
                }
            }
            // The server makes no raw press of a finger. The pointer has gone to it by now.
            Event::XinputRawTouchBegin(touch) if by_hand(touch.sourceid) => {
                let now = x.query_pointer(root)?.reply()?;
                tell(Did::Pressed { at: (now.root_x.into(), now.root_y.into()), time: touch.time });
            }
            // Device numbers are used again, so what was known about them is dropped.
            Event::XinputHierarchy(_) => hands.clear(),
            Event::MapNotify(_) | Event::ConfigureNotify(_) | Event::CirculateNotify(_) => tell(Did::Restacked),
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_is_never_a_hand() {
        assert!(is_hand(b"AT Translated Set 2 keyboard", false));
        assert!(!is_hand(b"Virtual core XTEST pointer", true));
        assert!(!is_hand(b"CUA v1.x.y.z uinput pointer", false));
    }
}
