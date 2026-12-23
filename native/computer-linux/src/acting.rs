//! The Tendy that has this desktop: it goes to what it acts on, jabs at it or types.

use std::cell::RefCell;
use std::io::Cursor;
use std::path::Path;
use std::rc::Rc;
use std::time::{Duration, Instant};

use gtk::prelude::*;
use gtk::{cairo, gdk, glib};

use crate::Spot;
use crate::bar::{Act, Deed, let_through};

/// The drawings native/computer/acting/draw.py makes, by their place in its list.
const COLUMNS: usize = 5;
const STANDING: usize = 0;
const REACHING: usize = 2;
const POINTING: usize = 3;
const PRESSING: usize = 4;
const SETTLING: usize = 5;
const TYPING: [usize; 12] = [6, 7, 8, 7, 6, 7, 8, 7, 9, 7, 8, 7];
const CELL: (f64, f64) = (240.0, 256.0);

const WIDTH: f64 = 90.0;
const HEIGHT: f64 = 96.0;
// The raised hand in a drawing, from its top left, as shares of its size.
const HAND: (f64, f64) = (0.17, 0.33);
const SHORT: f64 = 14.0;
const RING: f64 = 40.0;
/// Room around the drawing for the ring and the jab.
const ROOM: f64 = 40.0;

const GLIDE: f64 = 0.12;
const RINGS_FOR: f64 = 0.3;
const TYPES_FOR: f64 = 0.9;
const BEAT: f64 = 0.045;

/// Where a Tendy stands by a spot: its raised hand just short of it, on the other side near the right edge.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Stance {
    left: f64,
    top: f64,
    mirrored: bool,
}

impl Stance {
    fn by(spot: Spot, screen: (f64, f64, f64, f64)) -> Self {
        let (x, y, w, h) = screen;
        let left = spot.x + SHORT - HAND.0 * WIDTH;
        let mirrored = left + WIDTH > x + w;
        let left = if mirrored { spot.x - SHORT - (1.0 - HAND.0) * WIDTH } else { left };
        let top = spot.y + SHORT - HAND.1 * HEIGHT;
        Self { left: left.clamp(x, x + w - WIDTH), top: top.clamp(y, y + h - HEIGHT), mirrored }
    }
}

struct Playing {
    since: Instant,
    from: (f64, f64),
    glide: f64,
    frames: Vec<(usize, f64)>,
    rings: bool,
}

struct State {
    sheet: cairo::ImageSurface,
    at: Stance,
    spot: Spot,
    playing: Option<Playing>,
}

impl State {
    fn whole(playing: &Playing) -> f64 {
        let frames: f64 = playing.frames.iter().map(|(_, seconds)| seconds).sum();
        playing.glide + if playing.rings { frames.max(RINGS_FOR) } else { frames }
    }

    /// The place, the drawing and the ring now.
    fn now(&self) -> ((f64, f64), usize, Option<f64>) {
        let to = (self.at.left, self.at.top);
        let Some(playing) = &self.playing else { return (to, STANDING, None) };
        let past = playing.since.elapsed().as_secs_f64();
        let share = if playing.glide > 0.0 { (past / playing.glide).min(1.0) } else { 1.0 };
        let eased = 1.0 - (1.0 - share).powi(3);
        let place = (playing.from.0 + (to.0 - playing.from.0) * eased, playing.from.1 + (to.1 - playing.from.1) * eased);
        let mut left = past - playing.glide;
        let mut cell = if left < 0.0 { REACHING } else { STANDING };
        if left >= 0.0 {
            for (frame, seconds) in &playing.frames {
                if left < *seconds {
                    cell = *frame;
                    break;
                }
                left -= seconds;
            }
        }
        let ring = Some((past - playing.glide - 0.05) / RINGS_FOR).filter(|share| playing.rings && (0.0..1.0).contains(share));
        (place, cell, ring)
    }
}

pub struct Actor {
    pub face: String,
    pub window: gtk::Window,
    state: Rc<RefCell<State>>,
}

impl Drop for Actor {
    fn drop(&mut self) {
        unsafe { self.window.destroy() };
    }
}

fn read(path: &Path) -> Option<cairo::ImageSurface> {
    let bytes = std::fs::read(path).ok()?;
    let mut picture = image_webp::WebPDecoder::new(Cursor::new(bytes)).ok()?;
    let (width, height) = picture.dimensions();
    let mut pixels = vec![0; picture.output_buffer_size()?];
    picture.read_image(&mut pixels).ok()?;
    let mut sheet = cairo::ImageSurface::create(cairo::Format::ARgb32, width.try_into().ok()?, height.try_into().ok()?).ok()?;
    {
        let mut out = sheet.data().ok()?;
        // Cairo wants blue, green, red, alpha, with the colours weighted by the alpha.
        for (from, to) in pixels.as_chunks::<4>().0.iter().zip(out.as_chunks_mut::<4>().0) {
            let weighted = |colour: u8| (u16::from(colour) * u16::from(from[3]) / 255) as u8;
            to.copy_from_slice(&[weighted(from[2]), weighted(from[1]), weighted(from[0]), from[3]]);
        }
    }
    Some(sheet)
}

impl Actor {
    /// None when its drawings are not there: the bar and the edge still say who acts.
    pub fn new(face: &str, faces: &Path, window: gtk::Window) -> Option<Self> {
        let sheet = read(&faces.join(format!("{face}.webp")))?;
        let screen = whole(Spot { x: 0.0, y: 0.0 })?;
        let spot = Spot { x: screen.0 + screen.2 / 2.0, y: screen.1 + 60.0 };
        let state = Rc::new(RefCell::new(State { sheet, at: Stance::by(spot, screen), spot, playing: None }));
        window.set_default_size((WIDTH + ROOM * 2.0) as i32, (HEIGHT + ROOM * 2.0) as i32);
        let kept = Rc::downgrade(&state);
        window.connect_draw(move |window, context| {
            if let Some(state) = kept.upgrade() {
                let _ = draw(&state.borrow(), window, context);
            }
            glib::Propagation::Stop
        });
        let actor = Self { face: face.to_owned(), window, state };
        actor.place();
        actor.window.show();
        let_through(&actor.window, true);
        Some(actor)
    }

    fn place(&self) {
        let ((x, y), _, _) = self.state.borrow().now();
        self.window.move_((x - ROOM).round() as i32, (y - ROOM).round() as i32);
        self.window.queue_draw();
    }

    pub fn follow(&self, spot: Spot) {
        // A click moves the pointer too, and the Tendy is on its way there already.
        if self.state.borrow().playing.is_some() {
            return;
        }
        self.stand(spot, 0.0, Vec::new(), false);
    }

    pub fn act(&self, act: &Act) {
        let spot = act.at.unwrap_or(self.state.borrow().spot);
        let glide = if act.at.is_some() { GLIDE } else { 0.0 };
        match act.does {
            Deed::Click => self.stand(spot, glide, vec![(POINTING, 0.04), (PRESSING, 0.11), (SETTLING, 0.09)], true),
            Deed::Type => self.stand(spot, glide, (0..(TYPES_FOR / BEAT) as usize).map(|beat| (TYPING[beat % TYPING.len()], BEAT)).collect(), false),
            Deed::Go => self.stand(spot, glide, Vec::new(), false),
        }
    }

    fn stand(&self, spot: Spot, glide: f64, frames: Vec<(usize, f64)>, rings: bool) {
        let Some(screen) = whole(spot) else { return };
        let is_still = gtk::Settings::default().is_some_and(|settings| !settings.is_gtk_enable_animations());
        let was_playing = {
            let mut state = self.state.borrow_mut();
            let (from, _, _) = state.now();
            state.at = Stance::by(spot, screen);
            state.spot = spot;
            let playing = Playing { since: Instant::now(), from, glide: if is_still { 0.0 } else { glide }, frames: if is_still { Vec::new() } else { frames }, rings };
            let playing = Some(playing).filter(|playing| State::whole(playing) > 0.0);
            std::mem::replace(&mut state.playing, playing).is_some()
        };
        self.place();
        if was_playing || self.state.borrow().playing.is_none() {
            return;
        }
        let (kept, window) = (Rc::downgrade(&self.state), self.window.downgrade());
        glib::timeout_add_local(Duration::from_millis(16), move || {
            let (Some(state), Some(window)) = (kept.upgrade(), window.upgrade()) else { return glib::ControlFlow::Break };
            let is_over = state.borrow().playing.as_ref().is_none_or(|playing| playing.since.elapsed().as_secs_f64() > State::whole(playing));
            if is_over {
                state.borrow_mut().playing = None;
            }
            let ((x, y), _, _) = state.borrow().now();
            window.move_((x - ROOM).round() as i32, (y - ROOM).round() as i32);
            window.queue_draw();
            if is_over { glib::ControlFlow::Break } else { glib::ControlFlow::Continue }
        });
    }
}

/// The screen a spot is on.
fn whole(spot: Spot) -> Option<(f64, f64, f64, f64)> {
    let at = gdk::Display::default()?.monitor_at_point(spot.x as i32, spot.y as i32)?.geometry();
    Some((at.x().into(), at.y().into(), at.width().into(), at.height().into()))
}

fn draw(state: &State, window: &gtk::Window, context: &cairo::Context) -> Result<(), cairo::Error> {
    let (place, cell, ring) = state.now();
    let picture = cairo::ImageSurface::create(cairo::Format::ARgb32, (WIDTH + ROOM * 2.0) as i32, (HEIGHT + ROOM * 2.0) as i32)?;
    let on = cairo::Context::new(&picture)?;
    if let Some(share) = ring {
        let grown = 1.0 - (1.0 - share).powi(2);
        on.set_source_rgba(135.0 / 255.0, 223.0 / 255.0, 185.0 / 255.0, 1.0 - grown);
        on.set_line_width(3.0);
        on.arc(state.spot.x - place.0 + ROOM, state.spot.y - place.1 + ROOM, RING / 2.0 * (0.25 + 0.75 * grown), 0.0, std::f64::consts::TAU);
        on.stroke()?;
    }
    on.translate(ROOM, ROOM);
    if state.at.mirrored {
        on.translate(WIDTH, 0.0);
        on.scale(-1.0, 1.0);
    }
    on.scale(WIDTH / CELL.0, HEIGHT / CELL.1);
    on.rectangle(0.0, 0.0, CELL.0, CELL.1);
    on.clip();
    on.set_source_surface(&state.sheet, -((cell % COLUMNS) as f64) * CELL.0, -((cell / COLUMNS) as f64) * CELL.1)?;
    on.paint()?;
    drop(on);
    // With no compositor nothing is see-through, so the window takes the drawing's own shape.
    if !GtkWindowExt::screen(window).is_some_and(|screen| screen.is_composited()) {
        let shape = unsafe { cairo::Region::from_raw_full(gdk::ffi::gdk_cairo_region_create_from_surface(picture.to_raw_none())) };
        window.shape_combine_region(Some(&shape));
    }
    context.set_operator(cairo::Operator::Source);
    context.set_source_surface(&picture, 0.0, 0.0)?;
    context.paint()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: (f64, f64, f64, f64) = (0.0, 0.0, 1280.0, 800.0);

    #[test]
    fn stands_just_short_of_the_spot_and_inside_the_screen() {
        let stance = Stance::by(Spot { x: 400.0, y: 300.0 }, SCREEN);
        assert!(!stance.mirrored);
        assert!((stance.left + HAND.0 * WIDTH - 414.0).abs() < 0.01);
        let stance = Stance::by(Spot { x: 1270.0, y: 790.0 }, SCREEN);
        assert!(stance.mirrored);
        assert!(stance.left + WIDTH <= 1280.0 && stance.top + HEIGHT <= 800.0);
    }
}
