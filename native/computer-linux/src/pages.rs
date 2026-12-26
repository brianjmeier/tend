//! What a page of Chromium shows at a place. Asked for it, the browser sends the question on to its page, which answers once it rests, and
//! meanwhile says what the page found last, if that reaches there, or else a guess by the boxes it knows.
//!
//! Outside of all it shows a page finds itself, and then the browser says "the page" of every place in it. So once that is seen to come after
//! a question outside, whatever is said next is what the page has found for a later question. Questions are answered in turn, so nothing that
//! was asked before can come after it.

use std::cell::Cell;
use std::time::Duration;

use crate::Spot;

const ASKS_EVERY: Duration = Duration::from_millis(5);
/// How long a page is left in peace after the first question outside: at least, and at most when it took longer before.
const FIRST_PAUSE: Duration = Duration::from_millis(12);
const MOST_FIRST_PAUSE: Duration = Duration::from_millis(40);
/// How often a page may go on to name itself where it often finds nothing, and for how many times what it took before.
const FEW: u32 = 3;
const TIMES: u32 = 3;
/// After how long at least no question outside still waits.
const RESTED: Duration = Duration::from_millis(300);
/// How long at least a page inside the page has to go on finding the same.
const STAYS_FOR: Duration = Duration::from_millis(60);
/// How long nothing has to be found at a place before it is taken for what it is, at least.
const NOTHING_FOR: Duration = Duration::from_millis(120);

pub trait Page {
    type Thing: PartialEq;
    /// Asks what lies outside of all the page shows.
    fn asks_outside(&self);
    /// Asks what lies at a place, and gives what is said at once. None when the app does not answer.
    fn says(&self, at: Spot) -> Option<Self::Thing>;
    fn is_page(&self, thing: &Self::Thing) -> bool;
    fn now(&self) -> Duration;
    fn waits(&self, time: Duration);
}

/// What is known of a page from the questions before.
#[derive(Clone, Copy, Default)]
pub struct Pace {
    /// The longest it took of late.
    slowest: Duration,
    asked: Duration,
    /// How many questions outside may still wait. The answer to one would be taken for that to a later one.
    owed: u32,
}

/// How long a page is asked about one place.
#[derive(Clone, Copy)]
pub struct Patience {
    pub within: Duration,
    /// How long at most the page is left to rest before, when something from before may still wait.
    pub rests: Duration,
    /// Whether it is left soon when it finds nothing, as where a row is all words.
    pub is_short: bool,
    /// Whether the place is in a page inside the page, which answers later than the page itself, and so out of turn.
    pub is_inside: bool,
}

/// What the page has found at a place, and the page itself for nothing that it tells of. None when it did not come to look in time.
pub fn looks<P: Page>(page: &P, pace: &Cell<Pace>, at: Spot, patience: Patience) -> Option<P::Thing> {
    let Pace { slowest: before, asked, owed } = pace.get();
    if owed > 0 {
        let rest = (asked + RESTED.max(before * 2)).saturating_sub(page.now());
        if rest > patience.rests {
            return None;
        }
        page.waits(rest);
    }
    let began = page.now();
    let until = began + patience.within;
    // Halved each time, so that one long pause is not held against a page for ever.
    let slowest = Cell::new(before / 2);
    let sent = Cell::new(0_u32);
    let found = found(page, at, until, patience, &slowest, &sent);
    pace.set(Pace { slowest: slowest.get(), asked: page.now(), owed: sent.get().saturating_sub(u32::from(found.is_some())) });
    found
}

fn found<P: Page>(page: &P, at: Spot, until: Duration, Patience { is_short, is_inside, .. }: Patience, slowest: &Cell<Duration>, sent: &Cell<u32>) -> Option<P::Thing> {
    // A wait can consume the rest of the budget. Do not send another probe
    // after that, or trust a reply that was still on the bus at the deadline.
    let wait = |time: Duration| {
        page.waits(time.min(until.saturating_sub(page.now())));
        page.now() < until
    };
    let read = || {
        if page.now() >= until {
            return None;
        }
        let said = page.says(at)?;
        (page.now() < until).then_some(said)
    };
    let took = |since: Duration| slowest.set(slowest.get().max(page.now().saturating_sub(since)));
    // Asks until it says anything but the page.
    let next = |mut said: P::Thing| {
        let since = page.now();
        let mut more = 0;
        while page.is_page(&said) && page.now() < until && !(is_short && more >= FEW && page.now() >= since + slowest.get() * TIMES) {
            if !wait(ASKS_EVERY * (1 + more / FEW)) {
                break;
            }
            said = read()?;
            more += 1;
        }
        if !page.is_page(&said) {
            took(since);
        }
        Some(said)
    };
    // While the page is named already, it cannot be seen to come.
    let mut said = next(read()?)?;
    if page.is_page(&said) {
        return Some(said);
    }
    let since = page.now();
    let mut pause = slowest.get().clamp(FIRST_PAUSE, MOST_FIRST_PAUSE);
    while !page.is_page(&said) {
        if page.now() >= until {
            took(since);
            return None;
        }
        // Whatever is asked right after it hides that the page has looked outside, so it is left in peace for longer each time. That is seldom
        // needed, and then few questions are left behind. What a page inside it still finds has to be there before.
        if sent.get() > 0 {
            pause *= 2;
        }
        if (sent.get() > 0 || is_inside) && !wait(pause) {
            took(since);
            return None;
        }
        page.asks_outside();
        sent.set(sent.get() + 1);
        if !wait(pause) {
            took(since);
            return None;
        }
        let Some(next) = read() else {
            took(since);
            return None;
        };
        said = next;
    }
    took(since);
    let since = page.now();
    let mut said = next(said)?;
    // The page inside has all that was asked before by now, and answers it in turn before this. So what it finds here is what stays.
    let stays = STAYS_FOR.max((page.now().saturating_sub(since)) * TIMES);
    let mut stood = page.now();
    while is_inside && !page.is_page(&said) && page.now() < stood + stays {
        if !wait(ASKS_EVERY) {
            return None;
        }
        let now = next(read()?)?;
        if now != said {
            (said, stood) = (now, page.now());
        }
    }
    Some(said)
}

/// Whether the page finds nothing at all at a place, right after it found something beside it. What covers the place would be named there in
/// the place of the page, after a question outside, or as the page in the place of what was found beside it.
pub fn finds_nothing<P: Page>(page: &P, pace: &Cell<Pace>, at: Spot, is_known: impl Fn(&P::Thing) -> bool, patience: Patience) -> bool {
    let within = NOTHING_FOR.max(pace.get().slowest * TIMES);
    let until = page.now() + within;
    while page.now() < until {
        if !page.says(at).is_some_and(|said| is_known(&said)) {
            return false;
        }
        page.waits(ASKS_EVERY);
    }
    pace.set(Pace { asked: page.now(), ..pace.get() });
    looks(page, pace, at, Patience { within, is_short: false, ..patience }).is_some_and(|found| page.is_page(&found))
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::collections::VecDeque;

    use super::*;

    const fn ms(ms: u64) -> Duration {
        Duration::from_millis(ms)
    }

    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Thing {
        Page,
        /// The one that is to be clicked.
        Row,
        /// What the row is in.
        Holder,
        /// What covers all of the row, and a word on it that is only at its middle.
        Lid,
        Word,
        /// What covers the row and ends right behind it.
        Patch,
        /// A row somewhere else, clicked before.
        Other,
    }
    use Thing::{Holder, Lid, Other, Patch, Row, Word};

    const OUTSIDE: usize = 0;
    const MIDDLE: usize = 1;
    const RIM: usize = 2;
    const BESIDE: usize = 3;
    const ELSEWHERE: usize = 4;

    fn at(place: usize) -> Spot {
        Spot { x: place as f64, y: 0.0 }
    }

    /// A page that works and rests in turn, with the questions that wait for it.
    struct Queue {
        works: Duration,
        rests: Duration,
        /// How long it looks for one answer, and how much later that of a page inside it comes.
        looks: Duration,
        inside: Duration,
        /// What it finds at each place, or nothing that it tells of.
        finds: [Option<Thing>; 5],
        now: Cell<Duration>,
        /// Until when it is at the last thing it did.
        until: Cell<Duration>,
        asked: RefCell<VecDeque<(Duration, usize)>>,
        coming: RefCell<Vec<(Duration, Thing)>>,
        found: Cell<Thing>,
    }

    impl Queue {
        /// When it can look next, as it only does while it rests.
        fn rested(&self, from: Duration) -> Duration {
            let round = self.works + self.rests;
            if self.works.is_zero() {
                return from;
            }
            let into = Duration::from_nanos((from.as_nanos() % round.as_nanos()) as u64);
            if into < self.rests { from } else { from + (round - into) }
        }

        fn comes_to(&self, now: Duration) {
            self.now.set(now);
            let mut asked = self.asked.borrow_mut();
            while let Some((since, place)) = asked.front().copied() {
                let done = self.rested(self.until.get().max(since)) + self.looks;
                if done > now {
                    break;
                }
                asked.pop_front();
                self.until.set(done);
                if let Some(thing) = self.finds[place] {
                    self.coming.borrow_mut().push((if place == OUTSIDE { done } else { done + self.inside }, thing));
                }
            }
            let mut coming = self.coming.borrow_mut();
            coming.sort_by_key(|(when, _)| *when);
            while coming.first().is_some_and(|(when, _)| *when <= now) {
                self.found.set(coming.remove(0).1);
            }
        }
    }

    impl Page for Queue {
        type Thing = Thing;

        fn asks_outside(&self) {
            self.asked.borrow_mut().push_back((self.now.get(), OUTSIDE));
        }

        fn says(&self, at: Spot) -> Option<Thing> {
            let place = at.x as usize;
            self.asked.borrow_mut().push_back((self.now.get(), place));
            let reaches: &[usize] = match self.found.get() {
                Thing::Page => &[MIDDLE, RIM, BESIDE, ELSEWHERE],
                Row | Patch => &[MIDDLE, RIM],
                Holder | Lid => &[MIDDLE, RIM, BESIDE],
                Word => &[MIDDLE],
                Other => &[ELSEWHERE],
            };
            let guess = [Thing::Page, Row, Row, Holder, Other][place];
            let said = if reaches.contains(&place) { self.found.get() } else { guess };
            // The answer takes a moment to come over the bus.
            self.comes_to(self.now.get() + Duration::from_micros(700));
            Some(said)
        }

        fn is_page(&self, thing: &Thing) -> bool {
            *thing == Thing::Page
        }

        fn now(&self) -> Duration {
            self.now.get()
        }

        fn waits(&self, time: Duration) {
            self.comes_to(self.now.get() + time);
        }
    }

    /// Pages of many rhythms, each met at another moment, with those things at the middle and the rim of the row and beside it.
    fn queues(finds: [Option<Thing>; 3], inside: Duration) -> impl Iterator<Item = (Queue, Duration)> {
        let [middle, rim, beside] = finds;
        let rhythms = [(0, 1), (12, 4), (30, 5), (30, 15), (80, 5), (80, 15), (120, 5), (300, 5), (300, 30)];
        rhythms.into_iter().flat_map(move |(works, rests)| {
            (0..400_u64).map(move |nth| {
                let round = (works + rests) * 1000;
                let queue = Queue {
                    works: ms(works),
                    rests: ms(rests),
                    looks: Duration::from_micros([150, 600, 2_100][nth as usize % 3]),
                    inside,
                    finds: [Some(Thing::Page), middle, rim, beside, Some(Other)],
                    now: Cell::new(Duration::from_micros(10_000_000 + nth * 7_919 % round)),
                    until: Cell::default(),
                    asked: RefCell::default(),
                    coming: RefCell::default(),
                    found: Cell::new(Other),
                };
                // How long after the click before this one comes.
                (queue, ms(if nth % 2 == 0 { nth * 37 % 700 } else { nth * 41 % 3_000 }))
            })
        })
    }

    const LONG: Patience = Patience { within: ms(500), rests: ms(400), is_short: false, is_inside: false };
    const SHORT: Patience = Patience { is_short: true, ..LONG };

    #[test]
    fn a_row_under_a_lid_is_never_named_whatever_the_page_was_asked_before() {
        for inside in [ms(0), ms(3), ms(25)] {
            for (nth, (page, gap)) in queues([Some(Word), Some(Lid), Some(Lid)], inside).enumerate() {
                let pace = Cell::default();
                let is_inside = !inside.is_zero();
                looks(&page, &pace, at(ELSEWHERE), Patience { is_inside, ..LONG });
                page.waits(gap);
                for (place, patience) in [(RIM, SHORT), (MIDDLE, LONG), (RIM, LONG), (BESIDE, SHORT)] {
                    let found = looks(&page, &pace, at(place), Patience { is_inside, ..patience });
                    assert!(!matches!(found, Some(Row | Holder | Other)), "{found:?} at {place}, page {nth}, {inside:?} later inside");
                    assert!(found.is_some() || !page.works.is_zero(), "a calm page is read at {place}, page {nth}, {inside:?} later inside");
                }
            }
        }
    }

    #[test]
    fn a_row_that_shows_is_found_by_the_first_question_on_a_page_that_rests_often() {
        let (mut found, mut all) = (0, 0);
        for (page, _) in queues([None, Some(Row), Some(Holder)], ms(0)).filter(|(page, _)| page.works <= ms(120)) {
            let said = looks(&page, &Cell::default(), at(RIM), LONG);
            assert!(matches!(said, None | Some(Row | Thing::Page)), "{said:?}");
            all += 1;
            found += usize::from(said == Some(Row));
        }
        assert!(found * 100 >= all * 95, "{found} of {all}");
    }

    #[test]
    fn a_calm_page_is_read_within_a_few_questions() {
        for (page, _) in queues([None, Some(Row), Some(Holder)], ms(0)).filter(|(page, _)| page.works.is_zero()) {
            let (pace, began) = (Cell::default(), page.now());
            assert_eq!(looks(&page, &pace, at(RIM), LONG), Some(Row));
            assert_eq!(looks(&page, &pace, at(BESIDE), LONG), Some(Holder));
            assert!(page.now() - began < ms(50), "{:?}", page.now() - began);
            assert_eq!(looks(&page, &pace, at(MIDDLE), SHORT), Some(Thing::Page), "its words are told only as its name");
        }
    }

    #[test]
    fn only_a_row_of_words_with_nothing_over_it_is_found_to_be_nothing() {
        let is_known = |thing: &Thing| [Row, Holder].contains(thing);
        let opens = |finds: [Option<Thing>; 3], works: u64| {
            let pages = queues(finds, ms(0)).filter(move |(page, _)| page.works <= ms(works));
            pages.filter(|(page, _)| {
                let pace = Cell::default();
                looks(page, &pace, at(RIM), SHORT);
                looks(page, &pace, at(BESIDE), LONG) == Some(Holder) && finds_nothing(page, &pace, at(MIDDLE), is_known, LONG)
            })
        };
        assert_eq!(opens([None, None, Some(Holder)], 0).count(), 400, "a tab that is all words");
        // A sheet that the page does not tell of, and one more thing that it does, each ending right behind the row.
        assert_eq!(opens([Some(Thing::Page), Some(Thing::Page), Some(Holder)], 80).count(), 0);
        assert_eq!(opens([Some(Patch), Some(Patch), Some(Holder)], 80).count(), 0);
    }

    #[test]
    fn the_probe_deadline_includes_backoff_and_the_last_reply() {
        for within in [ms(120), ms(500)] {
            for (page, _) in queues([Some(Row), Some(Row), Some(Holder)], ms(0)) {
                let start = page.now();
                let found = looks(&page, &Cell::default(), at(MIDDLE), Patience { within, ..LONG });
                let elapsed = page.now() - start;
                // One call already on the bus can finish up to 700 microseconds late.
                assert!(elapsed <= within + Duration::from_micros(700), "{elapsed:?} for {within:?}");
                assert!(elapsed < within || found != Some(Row), "a late reply cannot authorize a click");
            }
        }
    }

    #[test]
    fn a_reply_already_on_the_bus_at_the_deadline_does_not_confirm_the_row() {
        let Some((page, _)) = queues([Some(Row), Some(Row), Some(Holder)], ms(0)).next() else { panic!("missing page") };
        let start = page.now();
        // The last read starts at 18.4 ms and finishes at 19.1 ms.
        let answer = looks(&page, &Cell::default(), at(MIDDLE), Patience { within: ms(19), ..LONG });
        assert_eq!(answer, None);
        assert!(page.now() - start <= Duration::from_micros(19_700));
    }
}
