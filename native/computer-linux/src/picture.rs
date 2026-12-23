//! A picture of one window, taken from that window and never from the screen, so that nothing of another app is in it.
//!
//! The X server is held for the moment it is taken. In that time the window's owner is read, and which windows lie over it.
//! With a compositor every window has a picture of its own, and it is whole. Without one the X server keeps only what
//! is on the screen, so whatever another window covers is made plain here, and nothing depends on what the server gives.

use gtk::gdk_pixbuf::{Colorspace, InterpType, Pixbuf};
use gtk::glib;
use serde::Deserialize;
use x11rb::connection::Connection;
use x11rb::protocol::composite::ConnectionExt as _;
use x11rb::protocol::xproto::{ConnectionExt as _, ImageFormat, ImageOrder, MapState, Window, WindowClass};

use crate::windows::{Desk, Failed};

const PLAIN: u8 = 0x80;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
pub struct Size {
    pub w: u16,
    pub h: u16,
}

pub struct Picture {
    pub kind: &'static str,
    pub data: String,
    /// Whether a part could not be read and is plain in it, as one that lies under another window or off the screen.
    pub is_partly_plain: bool,
}

/// A place inside the picture, in its pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Patch {
    left: usize,
    top: usize,
    right: usize,
    bottom: usize,
}

impl Patch {
    /// The part of a window of that size that lies under something at x and y, which count from the window's own top left.
    fn under(x: i32, y: i32, (w, h): (i32, i32), size: Size) -> Option<Self> {
        let within = |at: i32, most: u16| at.clamp(0, i32::from(most)).unsigned_abs() as usize;
        let patch = Self { left: within(x, size.w), top: within(y, size.h), right: within(x.saturating_add(w), size.w), bottom: within(y.saturating_add(h), size.h) };
        (patch.left < patch.right && patch.top < patch.bottom).then_some(patch)
    }
}

/// What was read of a window: the pixels of one part of it, and what lies over that.
struct Read {
    pixels: Vec<u8>,
    part: Patch,
    covered: Vec<Patch>,
}

/// The colours of the whole window, plain wherever nothing of its own was read.
fn colours(read: &Read, size: Size) -> Vec<u8> {
    let Read { pixels, part, covered } = read;
    let wide = usize::from(size.w) * 3;
    let mut rgb = vec![PLAIN; wide * usize::from(size.h)];
    let lines = pixels.chunks_exact((part.right - part.left) * 4);
    for (to, from) in rgb.chunks_exact_mut(wide).skip(part.top).zip(lines) {
        for (to, [blue, green, red, _]) in to[part.left * 3..part.right * 3].as_chunks_mut().0.iter_mut().zip(from.as_chunks().0) {
            *to = [*red, *green, *blue];
        }
    }
    for patch in covered {
        for line in rgb.chunks_exact_mut(wide).take(patch.bottom).skip(patch.top) {
            line[patch.left * 3..patch.right * 3].fill(PLAIN);
        }
    }
    rgb
}

fn packed(rgb: &[u8], size: Size, wanted: Size) -> Option<(&'static str, String)> {
    let (w, h) = (i32::from(size.w), i32::from(size.h));
    let whole = Pixbuf::from_bytes(&glib::Bytes::from(rgb), Colorspace::Rgb, false, 8, w, h, w * 3);
    let made = if wanted == size { whole } else { whole.scale_simple(wanted.w.into(), wanted.h.into(), InterpType::Bilinear)? };
    // A computer may lack the first. Every one has the second.
    [("jpeg", "image/jpeg", &[("quality", "80")][..]), ("png", "image/png", &[][..])]
        .into_iter()
        .find_map(|(name, kind, how)| made.save_to_bufferv(name, how).ok().map(|data| (kind, glib::base64_encode(&data).to_string())))
}

/// What lies over a window that has no picture of its own. Each is taken as a full rectangle, whatever its shape.
fn covering(desk: &Desk, frame: Window, (left, top): (i32, i32), size: Size) -> Result<Vec<Patch>, Failed> {
    let above = desk.x.query_tree(desk.root)?.reply()?.children.into_iter().skip_while(|one| *one != frame).skip(1);
    let mut patches = Vec::new();
    for one in above {
        // One that went meanwhile covers nothing. No other can go while the server is held.
        let (Ok(shown), Ok(place)) = (desk.x.get_window_attributes(one)?.reply(), desk.x.get_geometry(one)?.reply()) else { continue };
        if shown.map_state != MapState::VIEWABLE || shown.class == WindowClass::INPUT_ONLY {
            continue;
        }
        let edge = 2 * i32::from(place.border_width);
        let big = (i32::from(place.width) + edge, i32::from(place.height) + edge);
        patches.extend(Patch::under(i32::from(place.x) - left, i32::from(place.y) - top, big, size));
    }
    Ok(patches)
}

/// The window as it is now, when it is still that process's and of that size.
fn read(desk: &Desk, window: Window, pid: u32, size: Size) -> Result<Option<Read>, Failed> {
    let now = desk.x.get_geometry(window)?.reply()?;
    if desk.owner(window)? != pid || !desk.is_shown(window) || (now.width, now.height) != (size.w, size.h) {
        return Ok(None);
    }
    let frame = desk.outermost(window)?;
    // Only a window that is drawn apart from the screen has a picture of its own to name.
    let named = desk.x.generate_id()?;
    let is_apart = desk.x.composite_name_window_pixmap(frame, named)?.check().is_ok();
    let (part, covered) = if is_apart {
        desk.x.free_pixmap(named)?.ignore_error();
        (Patch::under(0, 0, (size.w.into(), size.h.into()), size), Vec::new())
    } else {
        let at = desk.x.translate_coordinates(window, desk.root, 0, 0)?.reply()?;
        let (left, top) = (i32::from(at.dst_x), i32::from(at.dst_y));
        let screen = desk.x.get_geometry(desk.root)?.reply()?;
        (Patch::under(-left, -top, (screen.width.into(), screen.height.into()), size), covering(desk, frame, (left, top), size)?)
    };
    let Some(part) = part else { return Ok(None) };
    let (x, y) = (i16::try_from(part.left)?, i16::try_from(part.top)?);
    let (w, h) = (u16::try_from(part.right - part.left)?, u16::try_from(part.bottom - part.top)?);
    let image = desk.x.get_image(ImageFormat::Z_PIXMAP, window, x, y, w, h, !0)?.reply()?;
    let is_known = matches!(image.depth, 24 | 32) && desk.x.setup().image_byte_order == ImageOrder::LSB_FIRST;
    let is_whole = image.data.len() == usize::from(w) * usize::from(h) * 4;
    Ok((is_known && is_whole).then_some(Read { pixels: image.data, part, covered }))
}

/// Takes it while the X server serves nobody else. None when the window is another's now, changed its size or cannot be read.
pub fn take(desk: &Desk, window: Window, pid: u32, size: Size, wanted: Size) -> Result<Option<Picture>, Failed> {
    desk.x.composite_query_version(0, 4)?.reply()?;
    desk.x.grab_server()?;
    let read = read(desk, window, pid, size);
    desk.x.ungrab_server()?;
    desk.x.flush()?;
    let Some(read) = read? else { return Ok(None) };
    let is_whole = read.covered.is_empty() && Some(read.part) == Patch::under(0, 0, (size.w.into(), size.h.into()), size);
    Ok(packed(&colours(&read, size), size, wanted).map(|(kind, data)| Picture { kind, data, is_partly_plain: !is_whole }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SMALL: Size = Size { w: 4, h: 3 };

    /// A window that is red, as the X server lays a pixel out, of which that part was read.
    fn red(part: Patch, covered: Option<Patch>) -> Read {
        Read { pixels: [0, 0, 0xff, 0].repeat((part.right - part.left) * (part.bottom - part.top)), part, covered: covered.into_iter().collect() }
    }

    fn is_red(rgb: &[u8]) -> Vec<bool> {
        rgb.as_chunks().0.iter().map(|pixel| *pixel != [PLAIN; 3] && *pixel == [0xff, 0, 0]).collect()
    }

    #[test]
    fn what_another_window_covers_is_plain_and_the_rest_is_kept() {
        let whole = Patch { left: 0, top: 0, right: 4, bottom: 3 };
        let covered = Patch::under(2, 1, (100, 100), SMALL);
        assert_eq!(covered, Some(Patch { left: 2, top: 1, right: 4, bottom: 3 }));
        let rgb = colours(&red(whole, covered), SMALL);
        assert_eq!(is_red(&rgb), [true, true, true, true, true, true, false, false, true, true, false, false]);
    }

    #[test]
    fn what_is_off_the_screen_is_plain() {
        let part = Patch { left: 1, top: 0, right: 4, bottom: 2 };
        let rgb = colours(&red(part, None), SMALL);
        assert_eq!(is_red(&rgb), [false, true, true, true, false, true, true, true, false, false, false, false]);
    }

    #[test]
    fn one_that_lies_beside_the_window_covers_nothing() {
        for (x, y) in [(4, 0), (0, 3), (-10, 0), (0, -10)] {
            assert_eq!(Patch::under(x, y, (10, 10), SMALL), None, "{x} {y}");
        }
        assert_eq!(Patch::under(-3, -3, (10, 10), SMALL), Some(Patch { left: 0, top: 0, right: 4, bottom: 3 }));
    }

    #[test]
    fn a_picture_is_made_as_small_as_it_is_asked_for() -> Result<(), glib::Error> {
        let size = Size { w: 200, h: 100 };
        let (kind, data) = packed(&[0x20; 200 * 100 * 3], size, Size { w: 100, h: 50 }).unwrap_or_default();
        assert!(kind.starts_with("image/"));
        let read = Pixbuf::from_stream(&gtk::gio::MemoryInputStream::from_bytes(&glib::Bytes::from_owned(glib::base64_decode(&data))), gtk::gio::Cancellable::NONE)?;
        assert_eq!((read.width(), read.height()), (100, 50));
        Ok(())
    }
}
