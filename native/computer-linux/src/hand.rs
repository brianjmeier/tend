//! Tells the person's own mouse and keyboard from what programs post, on X11.
//!
//! The X server names the device behind each raw event. What a program posts through XTEST comes from a
//! device the server marks as such, and the driver's own pointers carry its name.

use std::collections::HashMap;

use x11rb::connection::Connection;
use x11rb::protocol::Event;
use x11rb::protocol::xinput::{ConnectionExt as _, Device, DeviceType, EventMask, XIEventMask};
use x11rb::protocol::xproto::{ChangeWindowAttributesAux, ConnectionExt as _, EventMask as CoreMask};
use x11rb::rust_connection::RustConnection;

const ESCAPE: u32 = 0xff1b;
const DRIVER: &[u8] = b"CUA";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Did {
    /// The person's mouse moved, and the pointer is here.
    HandMoved(i32, i32),
    /// A program moved the pointer here.
    ProgramMoved(i32, i32),
    /// The person pressed Escape.
    Escape,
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

fn asked(x: &RustConnection, xtest: u32, device: u16) -> Result<bool, Failed> {
    let listed = x.xinput_xi_query_device(device)?.reply()?;
    let Some(info) = listed.infos.first() else { return Ok(false) };
    if matches!(info.type_, DeviceType::MASTER_POINTER | DeviceType::MASTER_KEYBOARD) {
        return Ok(false);
    }
    let mark = x.xinput_xi_get_property(device, false, xtest, 0, 0, 1)?.reply()?;
    Ok(is_hand(&info.name, mark.type_ != 0))
}

fn escapes(x: &RustConnection) -> Result<Vec<u32>, Failed> {
    let (first, last) = (x.setup().min_keycode, x.setup().max_keycode);
    let map = x.get_keyboard_mapping(first, last - first + 1)?.reply()?;
    Ok(map
        .keysyms
        .chunks(usize::from(map.keysyms_per_keycode))
        .zip(u32::from(first)..)
        .filter(|(syms, _)| syms.first() == Some(&ESCAPE))
        .map(|(_, code)| code)
        .collect())
}

/// The keyboards of the person's own.
pub fn keyboards(x: &RustConnection) -> Result<Vec<u16>, Failed> {
    let listed = x.xinput_xi_query_device(Device::ALL)?.reply()?;
    let is_xtest = |name: &[u8]| name.windows(5).any(|one| one == b"XTEST");
    Ok(listed.infos.iter().filter(|one| one.type_ == DeviceType::SLAVE_KEYBOARD && is_hand(&one.name, is_xtest(&one.name))).map(|one| one.deviceid).collect())
}

/// Tells what happens until the X server goes.
pub fn watch(tell: impl Fn(Did)) -> Result<(), Failed> {
    let (x, root) = tells_hands()?;
    let xtest = x.intern_atom(false, b"XTEST Device")?.reply()?.atom;
    let raw = XIEventMask::RAW_MOTION | XIEventMask::RAW_KEY_PRESS;
    x.xinput_xi_select_events(
        root,
        &[
            EventMask { deviceid: Device::ALL_MASTER.into(), mask: vec![raw] },
            EventMask { deviceid: Device::ALL.into(), mask: vec![XIEventMask::HIERARCHY] },
        ],
    )?
    .check()?;
    x.change_window_attributes(root, &ChangeWindowAttributesAux::new().event_mask(CoreMask::SUBSTRUCTURE_NOTIFY))?.check()?;
    let mut escape = escapes(&x)?;
    let mut hands: HashMap<u16, bool> = HashMap::new();
    loop {
        let event = x.wait_for_event()?;
        let mut by_hand = |device: u16| *hands.entry(device).or_insert_with(|| asked(&x, xtest, device).unwrap_or(false));
        match event {
            Event::XinputRawMotion(moved) => {
                // The driver's own pointers are not the one the person sees.
                let at = x.query_pointer(root)?.reply()?;
                let (left, top) = (at.root_x.into(), at.root_y.into());
                tell(if by_hand(moved.sourceid) { Did::HandMoved(left, top) } else { Did::ProgramMoved(left, top) });
            }
            Event::XinputRawKeyPress(key) if escape.contains(&key.detail) && by_hand(key.sourceid) => tell(Did::Escape),
            // Device numbers are used again, so what was known about them is dropped.
            Event::XinputHierarchy(_) => hands.clear(),
            Event::MappingNotify(_) => escape = escapes(&x)?,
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
