//! Which of the windows an app tells of is one on the screen. The app names none of them by the X server's number, so only the place and the size tell.

use serde::Serialize;

use crate::Spot;

/// Where a window is on the screen, and how large.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Frame {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// What a title bar, borders and a shadow add to a place at most. The driver allows as much, and asks for as much between two windows.
const AROUND: u32 = 160;
const APART: u32 = 24;

impl Frame {
    /// Whether a point is in it, its edges included.
    pub fn covers(self, at: Spot) -> bool {
        at.x >= self.x.into() && at.y >= self.y.into() && at.x <= (self.x + self.w).into() && at.y <= (self.y + self.h).into()
    }

    pub fn holds(self, (x, y): (i32, i32)) -> bool {
        x >= self.x && x < self.x + self.w && y >= self.y && y < self.y + self.h
    }

    pub fn meets(self, other: Self) -> bool {
        self.x < other.x + other.w && other.x < self.x + self.w && self.y < other.y + other.h && other.y < self.y + self.h
    }

    fn far_from(self, other: Self) -> u32 {
        [(self.x, other.x), (self.y, other.y), (self.w, other.w), (self.h, other.h)].iter().fold(0, |sum, (one, two)| sum.saturating_add(one.abs_diff(*two)))
    }

    fn scaled(self, scale: i32) -> Self {
        Self { x: self.x.saturating_mul(scale), y: self.y.saturating_mul(scale), w: self.w.saturating_mul(scale), h: self.h.saturating_mul(scale) }
    }

    pub fn is_near(self, other: Self) -> bool {
        self.far_from(other) <= AROUND
    }

    /// The one of these that is at this place, when no other is nearly as close.
    fn matching(self, among: &[Self]) -> Option<usize> {
        let mut far: Vec<(u32, usize)> = among.iter().enumerate().map(|(at, one)| (self.far_from(*one), at)).collect();
        far.sort_unstable();
        let (nearest, at) = *far.first()?;
        let is_alone = far.get(1).is_none_or(|(next, _)| next - nearest >= APART);
        (among[at].is_near(self) && is_alone).then_some(at)
    }
}

/// Which of several windows at one place is in front, when the window manager has this one there and the app says of one alone that
/// it is active. The app can be late with that. Its title says at once whether it was, unless another one has the same.
#[derive(Debug, PartialEq)]
pub enum Front {
    Sure(usize),
    /// It is this one when the app says the same a moment later.
    Perhaps(usize),
    Unsure,
}

pub fn front_of(active: &[bool], names: &[String], title: &str) -> Front {
    // One that is called just so is meant before those.
    let is_just_so = names.iter().any(|name| name == title);
    let is_called_so = |name: &String| if is_just_so { name == title } else { is_called(name, title) };
    let each: Vec<usize> = active.iter().enumerate().filter(|(_, is_active)| **is_active).map(|(at, _)| at).collect();
    let [at] = each[..] else { return Front::Unsure };
    if !names.get(at).is_some_and(is_called_so) {
        return Front::Unsure;
    }
    if names.iter().filter(|name| is_called_so(name)).count() == 1 { Front::Sure(at) } else { Front::Perhaps(at) }
}

/// A window by its size and its title, as an app that does not say where its windows are tells of it.
#[derive(Clone, Debug, PartialEq)]
pub struct Sized {
    pub at: Frame,
    pub title: String,
}

/// Turns the places an app tells into those on the screen: how many pixels there one of the app's own is, and where its first one is.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Lens {
    pub x: f64,
    pub y: f64,
    pub scale: f64,
}

impl Lens {
    /// Of an app that tells places as they are.
    pub const SAME: Self = Self { x: 0.0, y: 0.0, scale: 1.0 };

    pub fn on_screen(self, place: Frame) -> Frame {
        let across = |own: i32, from: f64| (from + f64::from(own) * self.scale).round() as i32;
        Frame { x: across(place.x, self.x), y: across(place.y, self.y), w: across(place.w, 0.0), h: across(place.h, 0.0) }
    }

    /// How a place on the screen would be told.
    pub fn told(self, place: Frame) -> Frame {
        let own = |across: i32, from: f64| ((f64::from(across) - from) / self.scale).round() as i32;
        Frame { x: own(place.x, self.x), y: own(place.y, self.y), w: own(place.w, 0.0), h: own(place.h, 0.0) }
    }

    /// The one that puts the corner of a window where the X server has it.
    fn by_corner(told: Frame, on_screen: Frame, scale: f64) -> Self {
        // An app that draws at its own size counts from the corner of the screen, whatever it is late to say of its window.
        if scale == 1.0 {
            return Self::SAME;
        }
        Self { x: f64::from(on_screen.x) - f64::from(told.x) * scale, y: f64::from(on_screen.y) - f64::from(told.y) * scale, scale }
    }
}

/// The lens for the places an app tells for the whole screen, by what it says of the window itself. `clients` are the window as the X server
/// has it and without the shadow the app draws around it, and one that `goes_between` draws at broken scales as well. None when no scale
/// explains it, so that nobody can say where a thing in it is.
pub fn lens_of(told: Frame, clients: &[Frame], goes_between: bool) -> Option<Lens> {
    let whole = clients.iter().find_map(|client| Some(Lens::by_corner(told, *client, scale_of(told, *client)?.into())));
    let between = || clients.iter().find_map(|client| Some(Lens::by_corner(told, *client, between(told, *client)?)));
    whole.or_else(|| if goes_between { between() } else { None }).or_else(|| framed(told, *clients.last()?, if goes_between { 1 } else { *SCALES.end() }))
}

/// The scale between two whole numbers a window is drawn at. An app tells its size in whole pixels of its own, so each side fits a small range.
fn between(told: Frame, on_screen: Frame) -> Option<f64> {
    let fits = |own: i32, across: i32| (own > 1).then(|| (f64::from(across) / f64::from(own + 1), f64::from(across) / f64::from(own - 1)));
    let (width, height) = (fits(told.w, on_screen.w)?, fits(told.h, on_screen.h)?);
    let (least, most) = (width.0.max(height.0), width.1.min(height.1));
    (1.0 <= least && least <= most && most <= f64::from(*SCALES.end())).then(|| f64::midpoint(least, most))
}

/// The lens of a window that its app tells with the title bar and the borders around it, which only add to its size.
fn framed(told: Frame, client: Frame, most: i32) -> Option<Lens> {
    let is_around = |scale: &i32| told.scaled(*scale).w >= client.w - scale && told.scaled(*scale).h >= client.h - scale;
    let lens = Lens { scale: (*SCALES.start()..=most).find(is_around)?.into(), ..Lens::SAME };
    told.is_near(lens.told(client)).then_some(lens)
}

/// The lens for what is in a page. Chromium tells its own parts in its own pixels and its pages in those of the screen. `fills` is where on the
/// screen the page lies, and only its left edge and its width count, since it can be longer than what is seen of it.
pub fn page_lens(told: Frame, fills: Frame, rest: Lens) -> Option<Lens> {
    let is_filled = |lens: &Lens| {
        let page = lens.on_screen(told);
        page.x.abs_diff(fills.x) + page.w.abs_diff(fills.w) <= APART
    };
    match [rest, Lens::SAME].into_iter().filter(is_filled).collect::<Vec<_>>()[..] {
        [lens] => Some(lens),
        _ => None,
    }
}

/// Which of the windows an app tells of is the first of those it has open, at whatever scale it draws them, and the lens for it. One can lie where
/// another would at half its size, so the scale counts that explains most of them.
pub fn first_drawn(told: &[Frame], open: &[Frame], lens: impl Fn(Frame) -> Option<Lens>) -> Option<(usize, Lens)> {
    let fits = |at: usize| {
        let lens = lens(told[at])?;
        // Another window as large can be meant, so the place has to agree as well.
        let by_scale = Lens { scale: lens.scale, ..Lens::SAME };
        let open: Vec<Frame> = open.iter().map(|one| by_scale.told(*one)).collect();
        let explained = told.iter().filter(|one| open.iter().any(|open| one.is_near(*open))).count();
        (first_in(told, &open) == Some(at)).then_some((explained, at, lens))
    };
    let mut found: Vec<(usize, usize, Lens)> = (0..told.len()).filter_map(fits).collect();
    found.sort_by_key(|(explained, ..)| std::cmp::Reverse(*explained));
    match found[..] {
        [(_, at, lens)] => Some((at, lens)),
        [(most, at, lens), (next, ..), ..] if most > next => Some((at, lens)),
        _ => None,
    }
}

/// The whole numbers a window is drawn at. GTK knows no others on X11.
const SCALES: std::ops::RangeInclusive<i32> = 1..=4;

/// The scale a window is drawn at, by its size on the screen and the one its app tells. None when no whole number fits both sides.
pub fn scale_of(told: Frame, on_screen: Frame) -> Option<i32> {
    SCALES.into_iter().find(|scale| is_as_large(told, on_screen, *scale))
}

fn is_as_large(told: Frame, on_screen: Frame, scale: i32) -> bool {
    let told = told.scaled(scale);
    // What does not divide evenly is left out of the size an app tells.
    let is_near = |one: i32, two: i32| one > 0 && one.abs_diff(two) <= scale.unsigned_abs();
    is_near(told.w, on_screen.w) && is_near(told.h, on_screen.h)
}

/// The same by the size, when at one scale alone no other window has that and the title agrees.
pub fn first_as_large(told: &[Sized], open: &[Sized]) -> Option<usize> {
    let own = open.first()?;
    let at_scale = |scale: i32| {
        let of_told: Vec<usize> = (0..told.len()).filter(|at| is_as_large(told[*at].at, own.at, scale)).collect();
        let [at] = of_told[..] else { return None };
        let is_alone = open.iter().filter(|one| is_as_large(told[at].at, one.at, scale)).count() == 1;
        (is_alone && is_called(&told[at].title, &own.title)).then_some(at)
    };
    let found: Vec<usize> = SCALES.into_iter().filter_map(at_scale).collect();
    <[usize; 1]>::try_from(found).ok().map(|[at]| at)
}

/// Whether a name an app gives its window goes with the title. Some apps add their own name to that, and some tell it without.
pub fn is_called(name: &str, title: &str) -> bool {
    !name.is_empty() && !title.is_empty() && (title.starts_with(name) || name.starts_with(title))
}

/// Which of the windows an app tells of is the first of those it has open. None unless each is the other's only match.
fn first_in(told: &[Frame], open: &[Frame]) -> Option<usize> {
    let at = open.first()?.matching(told)?;
    (told[at].matching(open) == Some(0)).then_some(at)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HERE: Frame = Frame { x: 60, y: 120, w: 520, h: 560 };
    const THERE: Frame = Frame { x: 700, y: 120, w: 520, h: 560 };

    /// The same window as GTK has it, with the title bar and the borders around it.
    fn framed(one: Frame) -> Frame {
        Frame { x: one.x - 1, y: one.y - 26, w: one.w + 2, h: one.h + 27 }
    }

    #[test]
    fn a_window_is_known_by_its_place_with_or_without_its_frame() {
        assert_eq!(first_in(&[THERE, HERE], &[HERE, THERE]), Some(1));
        assert_eq!(first_in(&[framed(THERE), framed(HERE)], &[HERE, THERE]), Some(1));
        assert_eq!(first_in(&[HERE], &[HERE, THERE]), Some(0));
    }

    #[test]
    fn a_window_the_app_says_nothing_of_is_not_taken_for_its_other_one() {
        assert_eq!(first_in(&[THERE], &[HERE, THERE]), None);
        assert_eq!(first_in(&[], &[HERE]), None);
        // The silent one lies exactly over the other, or nearly.
        assert_eq!(first_in(&[HERE], &[HERE, HERE]), None);
        let near = Frame { x: HERE.x + 10, y: HERE.y + 10, ..HERE };
        assert_eq!(first_in(&[near], &[HERE, near]), None);
    }

    #[test]
    fn two_windows_at_one_place_cannot_be_told_apart() {
        assert_eq!(first_in(&[HERE, HERE], &[HERE, HERE]), None);
        assert_eq!(first_in(&[HERE, HERE], &[HERE, THERE]), None);
    }

    #[test]
    fn without_a_place_a_window_is_known_by_its_size_when_the_title_agrees() {
        let sized = |w: i32, title: &str| Sized { at: Frame { x: 0, y: 0, w, h: 300 }, title: title.to_owned() };
        let placed = |x: i32, one: Sized| Sized { at: Frame { x, y: 200, ..one.at }, ..one };
        let (notes, recipes) = (sized(520, "Notes"), sized(300, "Recipes"));
        let open = [placed(60, notes.clone()), placed(700, recipes.clone())];
        assert_eq!(first_as_large(&[recipes.clone(), notes.clone()], &open), Some(1));
        assert_eq!(first_as_large(&[notes.clone(), recipes.clone()], &[open[1].clone(), open[0].clone()]), Some(1));
        // The size of the one and the title of the other, or a size that two have.
        assert_eq!(first_as_large(&[sized(520, "Recipes"), sized(300, "Notes")], &open), None);
        assert_eq!(first_as_large(&[notes.clone(), sized(521, "Recipes")], &[open[0].clone(), placed(700, sized(521, "Recipes"))]), None);
        // The app says nothing of this one.
        assert_eq!(first_as_large(std::slice::from_ref(&recipes), &open), None);
        assert_eq!(first_as_large(&[sized(520, "")], &open), None);
    }

    #[test]
    fn the_scale_of_a_window_is_how_many_times_larger_it_is_on_the_screen() {
        let told = Frame { x: 0, y: 0, w: 520, h: 560 };
        let on_screen = |w: i32, h: i32| Frame { x: 60, y: 120, w, h };
        assert_eq!(scale_of(told, on_screen(520, 560)), Some(1));
        assert_eq!(scale_of(told, on_screen(1040, 1120)), Some(2));
        // It rounds its own size down.
        assert_eq!(scale_of(told, on_screen(1041, 1121)), Some(2));
        assert_eq!(scale_of(told, on_screen(1560, 1680)), Some(3));
        // While it is resized one side is ahead of the other, and between two whole numbers there is none.
        assert_eq!(scale_of(told, on_screen(1040, 700)), None);
        assert_eq!(scale_of(told, on_screen(780, 840)), None);
        assert_eq!(scale_of(Frame { w: 0, h: 0, ..told }, on_screen(1, 1)), None);
    }

    #[test]
    fn a_place_in_a_window_is_turned_into_one_on_the_screen_by_its_scale() {
        let name = Frame { x: 0, y: 58, w: 520, h: 34 };
        assert_eq!(Lens { x: 60.0, y: 120.0, scale: 1.0 }.on_screen(name), Frame { x: 60, y: 178, w: 520, h: 34 });
        assert_eq!(Lens { x: 60.0, y: 120.0, scale: 2.0 }.on_screen(name), Frame { x: 60, y: 236, w: 1040, h: 68 });
    }

    const fn frame(x: i32, y: i32, w: i32, h: i32) -> Frame {
        Frame { x, y, w, h }
    }

    /// Where the middle of a thing comes out, when the app tells its window so and the X server has it there.
    fn middle(told: Frame, clients: &[Frame], goes_between: bool, thing: Frame) -> Option<(i32, i32)> {
        let Frame { x, y, w, h } = lens_of(told, clients, goes_between)?.on_screen(thing);
        Some((x + w / 2, y + h / 2))
    }

    #[test]
    fn a_row_comes_out_where_it_is_drawn_at_any_scale() {
        // As they were measured: Qt and Chromium at 2 and at 1.5, and GTK 3 with its title bar.
        let qt = middle(frame(1, 238, 520, 560), &[frame(1, 475, 1040, 1120)], true, frame(10, 294, 502, 22));
        assert_eq!(qt, Some((521, 609)));
        let qt = middle(frame(593, 258, 519, 559), &[frame(890, 387, 779, 839)], true, frame(602, 314, 501, 22));
        assert_eq!(qt, Some((1280, 487)));
        let chromium = middle(frame(100, 80, 402, 302), &[frame(150, 120, 603, 453)], true, frame(100, 80, 35, 27));
        assert_eq!(chromium, Some((176, 140)));
        let gtk = middle(frame(759, 227, 521, 573), &[frame(1519, 475, 1040, 1120)], false, frame(759, 308, 520, 34));
        assert_eq!(gtk, Some((2038, 650)));
    }

    #[test]
    fn at_its_own_size_an_app_is_taken_at_its_word() {
        for (told, client) in [(HERE, HERE), (framed(HERE), HERE), (Frame { x: 0, y: 0, ..HERE }, HERE)] {
            assert_eq!(lens_of(told, &[client], true), Some(Lens::SAME));
            assert_eq!(lens_of(told, &[client], false), Some(Lens::SAME));
        }
    }

    #[test]
    fn a_window_with_a_shadow_of_its_own_is_as_large_as_its_app_says_with_it_or_without() {
        let clients = [frame(100, 100, 1092, 1172), frame(126, 122, 1040, 1120)];
        for told in [frame(63, 61, 520, 560), frame(50, 50, 546, 586)] {
            assert_eq!(middle(told, &clients, false, frame(63, 100, 520, 34)), Some((646, 234)));
        }
    }

    #[test]
    fn a_second_screen_that_counts_from_its_own_corner_shifts_nothing() {
        // Qt leaves the corner of each screen where it is and scales from there.
        let told = frame(2560 + 100, 60, 520, 560);
        let client = frame(2560 + 200, 120, 1040, 1120);
        assert_eq!(middle(told, &[client], true, frame(2560 + 110, 88, 500, 20)), Some((2560 + 720, 196)));
    }

    #[test]
    fn a_window_whose_scale_does_not_show_has_no_lens() {
        let client = frame(120, 240, 1040, 1120);
        // It is being resized, or its app tells no size, or one that no scale explains.
        assert_eq!(lens_of(frame(60, 120, 520, 400), &[client], true), None);
        assert_eq!(lens_of(frame(0, 0, 0, 0), &[client], true), None);
        assert_eq!(lens_of(frame(60, 120, 600, 300), &[client], false), None);
        // GTK draws at no broken scale, so a window half as large again is another one.
        assert_eq!(lens_of(frame(100, 80, 402, 302), &[frame(150, 120, 603, 453)], false), None);
        // Small as it is, a quarter larger is not the same with borders.
        assert!(lens_of(frame(20, 20, 200, 100), &[frame(25, 25, 250, 125)], true).is_some_and(|lens| (1.249..1.251).contains(&lens.scale)));
    }

    #[test]
    fn a_page_goes_by_the_pixels_that_fill_its_place() {
        let rest = Lens { x: 0.0, y: 0.0, scale: 2.0 };
        let fills = frame(200, 214, 800, 546);
        // Chromium tells its pages in the pixels of the screen, and another program may not.
        assert_eq!(page_lens(frame(200, 214, 800, 546), fills, rest), Some(Lens::SAME));
        assert_eq!(page_lens(frame(100, 107, 400, 273), fills, rest), Some(rest));
        // It is longer than what is seen of it, and beside a scroll bar.
        assert_eq!(page_lens(frame(200, -900, 785, 4000), fills, rest), Some(Lens::SAME));
        // It fills nothing there, or is so small that both fit.
        assert_eq!(page_lens(frame(200, 214, 600, 546), fills, rest), None);
        assert_eq!(page_lens(frame(10, 10, 10, 10), frame(20, 20, 20, 20), rest), None);
    }

    #[test]
    fn several_windows_are_told_apart_at_the_scale_that_explains_them() {
        let first = |told: &[Frame], open: &[Frame]| first_drawn(told, open, |one| lens_of(one, &open[..1], true)).map(|(at, lens)| (at, lens.scale));
        let half = |one: Frame| frame(one.x / 2, one.y / 2, one.w / 2, one.h / 2);
        let (one, two) = (frame(120, 240, 1040, 1120), frame(1400, 240, 1040, 1120));
        assert_eq!(first(&[half(two), half(one)], &[one, two]), Some((1, 2.0)));
        assert_eq!(first(&[half(two), half(one)], &[two, one]), Some((0, 2.0)));
        // One lies where the other would be at half its size, as a small window in the corner of a large one does.
        let (large, small) = (frame(0, 0, 1920, 1080), frame(0, 0, 960, 540));
        assert_eq!(first(&[large, small], &[large, small]), Some((0, 1.0)));
        assert_eq!(first(&[large, small], &[small, large]), Some((1, 1.0)));
        let doubled = |one: Frame| frame(one.x * 2, one.y * 2, one.w * 2, one.h * 2);
        assert_eq!(first(&[large, small], &[doubled(small), doubled(large)]), Some((1, 2.0)));
        // Two at one place, or one the app says nothing of.
        assert_eq!(first(&[half(one), half(one)], &[one, one]), None);
        assert_eq!(first(&[half(two)], &[one, two]), None);
    }

    #[test]
    fn two_windows_are_known_by_their_size_at_any_one_scale() {
        let sized = |x: i32, w: i32, title: &str| Sized { at: Frame { x, y: 0, w, h: w }, title: title.to_owned() };
        let told = [sized(0, 520, "Notes"), sized(0, 300, "Recipes")];
        let open = [sized(60, 600, "Recipes"), sized(700, 1040, "Notes")];
        assert_eq!(first_as_large(&told, &open), Some(1));
        // One is twice as large as the other, so its size alone fits both scales. The title settles it.
        let told = [sized(0, 300, "Notes"), sized(0, 600, "Recipes")];
        let open = [sized(60, 600, "Notes"), sized(700, 1200, "Recipes")];
        assert_eq!(first_as_large(&told, &open), Some(0));
        assert_eq!(first_as_large(&[sized(0, 300, "Notes"), sized(0, 600, "Notes")], &[sized(60, 600, "Notes"), sized(700, 1200, "Notes")]), None);
    }

    #[test]
    fn the_one_in_front_is_told_by_the_app_and_its_title_only_agrees_or_not() {
        let of = |active: [bool; 2], names: [&str; 2], title: &str| front_of(&active, &names.map(str::to_owned), title);
        assert_eq!(of([false, true], ["Notes", "Recipes"], "Recipes"), Front::Sure(1));
        assert_eq!(of([false, true], ["Notes", "Recipes"], "Recipes \u{2014} Harbour"), Front::Sure(1));
        assert_eq!(of([true, false], ["Tab - Harbour - Work", "Fern"], "Tab - Harbour"), Front::Sure(0));
        assert_eq!(of([true, false], ["Notes", "Notes two"], "Notes"), Front::Sure(0));
        assert_eq!(of([false, true], ["Notes", "Notes two"], "Notes two"), Front::Sure(1));
        // The app still says it of the one that was in front before.
        assert_eq!(of([true, false], ["Notes", "Notes two"], "Notes two"), Front::Unsure);
        assert_eq!(of([true, false], ["Notes", "Recipes"], "Recipes"), Front::Unsure);
        assert_eq!(of([true, false], ["New tab", "New tab"], "New tab"), Front::Perhaps(0));
        // The title alone names nobody.
        for active in [[false, false], [true, true]] {
            assert_eq!(of(active, ["Notes", "Recipes"], "Recipes"), Front::Unsure);
        }
        assert_eq!(of([true, false], ["", "Recipes"], "Recipes"), Front::Unsure);
    }

    #[test]
    fn a_place_the_app_gives_wrong_is_no_match() {
        assert_eq!(first_in(&[Frame { x: 0, y: 0, ..HERE }], &[HERE, THERE]), None);
        assert_eq!(first_in(&[Frame { x: i32::MIN, y: i32::MAX, w: -1, h: -1 }], &[HERE]), None);
    }
}
