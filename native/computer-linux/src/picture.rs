//! A picture of one window, taken from that window and never from the screen, so that nothing of another app is in it.
//!
//! The X server is held for the moment it is taken. In that time the window's owner is read, and which windows lie over it.
//! With a compositor every window has a picture of its own, and it is whole. Without one the X server keeps only what
//! is on the screen, so whatever another window covers is made plain here, and nothing depends on what the server gives.

use gtk::gdk_pixbuf::{Colorspace, InterpType, Pixbuf};
use gtk::glib;
use x11rb::connection::Connection;
use x11rb::protocol::xproto::{ConnectionExt as _, ImageFormat, ImageOrder, Window};

use crate::cover::{self, Patch, Shown, Size};
use crate::windows::{Desk, Failed};

const PLAIN: u8 = 0x80;

pub struct Picture {
    pub kind: &'static str,
    pub data: String,
    /// Whether a part could not be read and is plain in it, as one that lies under another window or off the screen.
    pub is_partly_plain: bool,
}

pub enum Taken {
    /// The window is another's now, changed its size or cannot be read.
    Not,
    /// Nothing of it is on the screen, so there is nothing to show.
    OutOfSight,
    Picture(Picture),
}

/// The pixels of the part of a window that can be read.
struct Read {
    pixels: Vec<u8>,
    shown: Shown,
}

/// The colours of the whole window, plain wherever nothing of its own was read.
fn colours(read: &Read, size: Size) -> Vec<u8> {
    let Read { pixels, shown: Shown { part, covered } } = read;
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

fn read(desk: &Desk, window: Window, shown: Shown) -> Result<Option<Read>, Failed> {
    let part = shown.part;
    let (x, y) = (i16::try_from(part.left)?, i16::try_from(part.top)?);
    let (w, h) = (u16::try_from(part.right - part.left)?, u16::try_from(part.bottom - part.top)?);
    let image = desk.x.get_image(ImageFormat::Z_PIXMAP, window, x, y, w, h, !0)?.reply()?;
    let is_known = matches!(image.depth, 24 | 32) && desk.x.setup().image_byte_order == ImageOrder::LSB_FIRST;
    let is_whole = image.data.len() == usize::from(w) * usize::from(h) * 4;
    Ok((is_known && is_whole).then_some(Read { pixels: image.data, shown }))
}

/// Takes it while the X server serves nobody else.
pub fn take(desk: &Desk, window: Window, pid: u32, size: Size, wanted: Size) -> Result<Taken, Failed> {
    desk.x.grab_server()?;
    let held = || -> Result<Result<Read, Taken>, Failed> {
        let Some(shown) = cover::shown(desk, window)? else { return Ok(Err(Taken::OutOfSight)) };
        let now = desk.x.get_geometry(window)?.reply()?;
        if desk.owner(window)? != pid || (now.width, now.height) != (size.w, size.h) {
            return Ok(Err(Taken::Not));
        }
        Ok(read(desk, window, shown)?.ok_or(Taken::Not))
    };
    let read = held();
    desk.x.ungrab_server()?;
    desk.x.flush()?;
    let read = match read? {
        Ok(read) => read,
        Err(why) => return Ok(why),
    };
    let is_whole = read.shown.covered.is_empty() && Some(read.shown.part) == Patch::under(0, 0, (size.w.into(), size.h.into()), size);
    Ok(packed(&colours(&read, size), size, wanted).map_or(Taken::Not, |(kind, data)| Taken::Picture(Picture { kind, data, is_partly_plain: !is_whole })))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SMALL: Size = Size { w: 4, h: 3 };

    /// A window that is red, as the X server lays a pixel out, of which that part was read.
    fn red(part: Patch, covered: Option<Patch>) -> Read {
        Read { pixels: [0, 0, 0xff, 0].repeat((part.right - part.left) * (part.bottom - part.top)), shown: Shown { part, covered: covered.into_iter().collect() } }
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
    fn a_picture_is_made_as_small_as_it_is_asked_for() -> Result<(), glib::Error> {
        let size = Size { w: 200, h: 100 };
        let (kind, data) = packed(&[0x20; 200 * 100 * 3], size, Size { w: 100, h: 50 }).unwrap_or_default();
        assert!(kind.starts_with("image/"));
        let read = Pixbuf::from_stream(&gtk::gio::MemoryInputStream::from_bytes(&glib::Bytes::from_owned(glib::base64_decode(&data))), gtk::gio::Cancellable::NONE)?;
        assert_eq!((read.width(), read.height()), (100, 50));
        Ok(())
    }
}
