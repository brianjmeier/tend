//! A real window from the app's own config: the compiled sheet reaches its page, the fonts load and
//! `data-appearance` paints from the setting and the system. Headless checks hid a page with no
//! sheet at all, so this one asks the webview what it computed. It also lays the real window out on
//! C8's fixture: boards fill it, regions stand off its edges, tabs clear the traffic lights, a pane
//! moves by its head, fields show, and a face's sprite decodes from a binary run by hand.

#[path = "unseen/mod.rs"]
mod unseen;

use std::process::exit;
use std::rc::Rc;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use dioxus::prelude::*;
use jiff::tz::TimeZone;
use serde_json::{Value, json};
use tend_app::capture::{Camera, CaptureAsks};
use tend_app::catalog::conversation::composer::Call;
use tend_app::desktop::camera::WindowCamera;
use tend_app::desktop::overran;
use tend_app::desktop::shell::desktop_config;
use tend_app::desktop::standing::shows;
use tend_app::face::{Edition, Face};
use tend_app::fixture::ports;
use tend_app::question::ask;
use tend_app::windows::{Layout, Opening, Window, WindowId};
use tend_view::fixture::templates;
use tend_view::{Data, Dot, Pose, Resolved, Subject, Templates};
use tend_wire::next::CaptureAsk;
use tend_world::{Clock, Install, Timers, World};

const GIVE_UP_AFTER: Duration = Duration::from_secs(60);

/// Asked again and again, each answer chased by garbage so a collection lands while it is in flight.
const ASKS_UNDER_CHURN: usize = 300;
const CHURN: &str = "setTimeout(() => { const junk = []; for (let i = 0; i < 200000; i++) junk.push({ i }); }, 0); return true;";

const READ: &str = r"
const root = getComputedStyle(document.documentElement);
const body = getComputedStyle(document.body);
return {
  appearance: document.documentElement.dataset.appearance,
  system: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  ink: root.getPropertyValue('--color-ink').trim(),
  background: body.backgroundColor,
  color: body.color,
  family: body.fontFamily,
  geist: (await document.fonts.load('13px Geist')).length,
  caveat: (await document.fonts.load('13px Caveat')).length,
};
";

const LAID_OUT: &str = r"
const box = (query) => document.querySelector(query).getBoundingClientRect();
const style = (query) => getComputedStyle(document.querySelector(query));
const title = document.createRange();
title.selectNodeContents(document.querySelector('[data-tab]:has([data-tab-close]) [role=tab]'));
const regions = [...document.querySelectorAll('[data-region]:not([data-foot])')].map((region) => region.getBoundingClientRect());
const overlapping = regions.some((a, n) => regions.slice(n + 1).some((b) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
const sprite = style('[data-sprite]').backgroundImage.slice(5, -2);
const colour = (token) => {
  const probe = document.createElement('i');
  probe.style.color = `var(${token})`;
  document.body.append(probe);
  const painted = getComputedStyle(probe).color;
  probe.remove();
  return painted;
};
const pressed = document.querySelector('[data-tab-bar] [aria-label^=Split]');
const tip_of = () => document.querySelector('[data-tab-bar] [role=tooltip]');
const until = async (done) => { for (let waited = 0; waited < 1500 && !done(); waited += 20) await new Promise((rest) => setTimeout(rest, 20)); };
pressed.focus();
await until(() => tip_of() && getComputedStyle(tip_of()).visibility === 'visible');
const tip = tip_of();
const tip_shown = { words: tip?.textContent, under: tip?.getBoundingClientRect().top >= pressed.getBoundingClientRect().bottom, ground: tip && getComputedStyle(tip).backgroundColor, ink: colour('--color-ink') };
pressed.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
await until(() => !tip_of());
const tip_gone = !tip_of();
document.activeElement?.blur();
document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Shift' }));
const keys_reach_pane = document.activeElement?.matches('[data-pane]');
const atlas = new Image();
atlas.src = sprite;
await atlas.decode();
const grabbed = () => {
  const head = box('[data-pane-head]');
  const at = document.elementFromPoint(head.left + head.width / 2, head.top + head.height / 2);
  return at.matches('[data-pane-handle]');
};
const crumb_press = () => {
  const press = document.createElement('button');
  press.textContent = 'crumb';
  document.querySelector('[data-pane-head] nav').append(press);
  const at = press.getBoundingClientRect();
  const hit = document.elementFromPoint(at.left + 2, at.top + 2) === press;
  press.remove();
  return hit;
};
const shown = (query) => { const field = style(query); return `${field.borderTopWidth} ${field.borderTopStyle}`; };
let walked = 0;
const counting = (event) => { if (event.metaKey && (event.key === '[' || event.key === ']')) walked += 1; };
document.addEventListener('keydown', counting, true);
const settle = (ms) => new Promise((done) => setTimeout(done, ms));
const swipe = async (on, deltaX, deltaY, events) => {
  walked = 0;
  for (let at = 0; at < events; at += 1) on.dispatchEvent(new WheelEvent('wheel', { deltaX, deltaY, bubbles: true }));
  await settle(240);
  return walked;
};
const board_el = document.querySelector('[data-board]');
const wide = document.createElement('div');
wide.style.cssText = 'overflow-x:auto;width:100px';
const within = document.createElement('div');
within.style.cssText = 'width:400px;height:4px';
wide.append(within);
board_el.append(wide);
const walks = {
  long: await swipe(board_el, -12, 0, 30),
  again: await swipe(board_el, -12, 0, 30),
  down: await swipe(board_el, -1, 14, 10),
  nudge: await swipe(board_el, -2, 0, 3),
  scroller_with_room: await swipe(within, 12, 0, 10),
  scroller_scrolled_back: await swipe(within, -12, 0, 10),
  scroller_at_its_edge: await swipe(within, -12, 0, 10),
};
wide.remove();
walked = 0;
board_el.dispatchEvent(new MouseEvent('mouseup', { button: 3, bubbles: true }));
board_el.dispatchEvent(new MouseEvent('mouseup', { button: 4, bubbles: true }));
board_el.dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true }));
walks.mouse = walked;
document.removeEventListener('keydown', counting, true);
return {
  walks,
  scrolls: document.documentElement.scrollHeight > innerHeight,
  height: innerHeight,
  board: box('[data-board]').bottom,
  grid: box('[data-foot]').bottom,
  tab: box('[data-tab]').left,
  clear: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--lights-clear')),
  title_to_close: box('[data-tab]:has([data-tab-close]) [data-tab-close]').left - title.getBoundingClientRect().right,
  pane_to_region: box('[data-region]').left - box('[data-pane]').left,
  region_padding: parseFloat(style('[data-region]').paddingLeft),
  lone_pane_outline: style('[data-pane]').outlineStyle,
  tab_height: box('[data-tab]').height,
  strip_height: box('[data-tab-bar]').height,
  tab_on: style('[data-tab]:has([aria-selected=true])').backgroundColor,
  control: colour('--color-control'),
  tip: tip_shown,
  tip_gone,
  keys_reach_pane,
  arrows_before_tabs: box('[data-history]').right <= box('[data-tabs]').left,
  region_edge: style('[data-region]').borderTopColor,
  line_strong: colour('--color-line-strong'),
  head_height: box('[data-pane-head]').height,
  jump_right_of_tabs: box('[data-jump]').left >= box('[data-tabs]').right,
  clock_at_the_end: box('[data-tab-bar]').right - box('[data-clock]').right,
  facts_in_bar: document.querySelector('[data-tab-bar] [data-count=asks]') !== null && document.querySelector('[data-pane] [data-count]') === null,
  grabbed_at_head: grabbed(),
  crumb_stays_a_press: crumb_press(),
  regions: regions.length,
  overlapping,
  atlas: atlas.naturalWidth,
  textarea: shown('[data-probe] textarea'),
  input: shown('[data-probe] input'),
  select: shown('[data-probe] select'),
};
";

fn light() -> Value {
    json!({ "appearance": "light", "ink": "#292430", "background": "rgb(255, 254, 253)", "color": "rgb(41, 36, 48)" })
}

fn dark() -> Value {
    json!({ "appearance": "dark", "ink": "#f0ebf2", "background": "rgb(38, 34, 43)", "color": "rgb(240, 235, 242)" })
}

async fn read() -> Value {
    ask(READ).await.unwrap_or_else(|error| panic!("the page did not answer: {error}"))
}

async fn show(mode: &str) -> Value {
    ask::<bool>(&shows(mode)).await.unwrap_or_else(|error| panic!("the page refused {mode}: {error}"));
    read().await
}

/// What a window must hold to be judged by eye: `page` as `LAID_OUT` read it.
fn laid_out(page: &Value) -> Result<(), String> {
    let number = |key: &str| page[key].as_f64().unwrap_or(f64::NAN);
    let held = [
        ("the page itself does not scroll", page["scrolls"] == false),
        ("the board reaches the window's foot", number("board") == number("height")),
        ("the foot stands at its board's foot", number("grid") >= number("board")),
        ("the first tab clears the traffic lights", number("clear") >= 74.0 && number("tab") >= number("clear")),
        ("a tab's title stands off its close", number("title_to_close") >= 6.0),
        ("regions stand off the pane", number("pane_to_region") >= 14.0),
        ("a region's text stands off its edge", number("region_padding") >= 12.0),
        ("the only pane wears no focus border", page["lone_pane_outline"] == "none"),
        ("the strip is the board's bar", number("strip_height") == 44.0),
        ("a tab is the board's height", number("tab_height") == 28.0),
        ("the open tab wears the control colour", page["tab_on"] == page["control"]),
        ("a region wears the strong line", page["region_edge"] == page["line_strong"]),
        ("a pane's head is the board's height", number("head_height") == 28.0),
        ("the jump stands right of the tabs", page["jump_right_of_tabs"] == true),
        ("the clock ends the bar", number("clock_at_the_end") == 12.0),
        ("the counts are the bar's, not a pane's", page["facts_in_bar"] == true),
        ("a pane is grabbed by its head", page["grabbed_at_head"] == true),
        ("the head's presses still press", page["crumb_stays_a_press"] == true),
        ("the template's areas hold", number("regions") > 1.0 && page["overlapping"] == false),
        ("the sprite decodes", number("atlas") == 480.0),
        ("hovering a press shows its name and keys", page["tip"]["words"] == "Split this pane⌘\\"),
        ("a tip stands under its press, in ink", page["tip"]["under"] == true && page["tip"]["ground"] == page["tip"]["ink"]),
        ("pressing puts the tip away", page["tip_gone"] == true),
        ("a key with the focus on nothing reaches the focused pane", page["keys_reach_pane"] == true),
        ("the arrows stand before the tabs", page["arrows_before_tabs"] == true),
        (
            "a swipe walks once however long, and a scroll, a nudge or a scroller with room does not",
            page["walks"]
                == json!({ "long": 1, "again": 1, "down": 0, "nudge": 0, "scroller_with_room": 0, "scroller_scrolled_back": 0, "scroller_at_its_edge": 1, "mouse": 2 }),
        ),
        ("a textarea shows", page["textarea"] == "1px solid"),
        ("an input shows", page["input"] == "1px solid"),
        ("a select shows", page["select"] == "1px solid"),
    ];
    match held.iter().find(|(_, held)| !held) {
        Some((what, _)) => Err(format!("{what}: {page}")),
        None => Ok(()),
    }
}

type Seen = Arc<Mutex<Option<Value>>>;

/// A pane's answer to one ask: its picture, or why it took none.
type Shot = Result<Vec<u8>, String>;

/// A daemon that asks the Home pane for one picture, and keeps what it answers.
#[derive(Default)]
struct OneAsk {
    asked: Mutex<bool>,
    listened: Mutex<Vec<Subject>>,
    answered: Mutex<Option<(String, Shot)>>,
}

impl CaptureAsks for OneAsk {
    fn listen<'a>(&'a self, board: &'a Subject) -> Call<'a, Option<CaptureAsk>> {
        self.listened.lock().unwrap_or_else(PoisonError::into_inner).push(board.clone());
        let first = !std::mem::replace(&mut *self.asked.lock().unwrap_or_else(PoisonError::into_inner), true);
        Box::pin(async move {
            if first {
                return Ok(Some(CaptureAsk { ask: "capture-1".to_owned() }));
            }
            futures::future::pending().await
        })
    }

    fn answer<'a>(&'a self, ask: &'a str, shot: Result<Vec<u8>, String>) -> Call<'a, ()> {
        *self.answered.lock().unwrap_or_else(PoisonError::into_inner) = Some((ask.to_owned(), shot));
        Box::pin(async { Ok(()) })
    }
}

/// The Home pane answered its ask with WebKit's PNG of itself, as large as the pane stands; kept
/// at `$BOARD_IMAGE_OUT` when set.
async fn captured(asks: &OneAsk) -> Result<(), String> {
    loop {
        let answered = asks.answered.lock().unwrap_or_else(PoisonError::into_inner).clone();
        if let Some((asked, shot)) = answered {
            let png = shot.map_err(|why| format!("the pane took no picture for {asked}: {why}"))?;
            if let Ok(out) = std::env::var("BOARD_IMAGE_OUT") {
                std::fs::write(&out, &png).map_err(|error| format!("{out}: {error}"))?;
            }
            let side = |at: usize| png.get(at..at + 4).map_or(0, |bytes| u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]));
            let pane: Value = ask::<Value>(
                "const box = document.querySelector('[data-pane]').getBoundingClientRect(); return [Math.round(box.width), Math.round(box.height)];",
            )
            .await
            .map_err(|error| format!("the pane did not answer: {error}"))?;
            let listened = asks.listened.lock().unwrap_or_else(PoisonError::into_inner).clone();
            return match (asked.as_str(), png.starts_with(b"\x89PNG"), json!([side(16), side(20)]) == pane, listened.first()) {
                ("capture-1", true, true, Some(Subject::Home)) => Ok(()),
                _ => Err(format!("the pane answered {asked} with {} bytes, {}x{} for a pane {pane}, listening on {listened:?}", png.len(), side(16), side(20))),
            };
        }
        ask::<bool>("return true;").await.map_err(|error| format!("the page did not answer: {error}"))?;
    }
}

async fn check(seen: Seen, asks: Rc<OneAsk>) -> Result<(), String> {
    for turn in 1..=ASKS_UNDER_CHURN {
        ask::<bool>(CHURN).await.map_err(|error| format!("answer {turn} of {ASKS_UNDER_CHURN} was lost under collections: {error}"))?;
    }
    let visibility = ask::<Value>("return document.visibilityState;").await.map_err(|error| format!("the page did not answer: {error}"))?;
    *seen.lock().unwrap_or_else(PoisonError::into_inner) = Some(json!({ "visibility": visibility, "waiting_on": "the layout" }));
    let page = ask(LAID_OUT).await.map_err(|error| format!("the layout did not read: {error}"))?;
    laid_out(&page)?;
    *seen.lock().unwrap_or_else(PoisonError::into_inner) = Some(json!({ "visibility": visibility, "waiting_on": "the pane's capture" }));
    captured(&asks).await?;
    let first = read().await;
    let expect = |what: &str, page: &Value, wanted: &Value| {
        let held = wanted.as_object().is_some_and(|wanted| wanted.iter().all(|(key, value)| page[key] == *value));
        if held { Ok(()) } else { Err(format!("{what}: wanted {wanted}, the page has {page}")) }
    };
    expect("before the setting is read", &first, &dark())?;
    expect("the fonts", &first, &json!({ "geist": 1, "caveat": 1 }))?;
    if !first["family"].as_str().is_some_and(|family| family.starts_with("Geist")) {
        return Err(format!("the page is not in Geist: {first}"));
    }
    expect("chosen light", &show("light").await, &light())?;
    expect("chosen dark", &show("dark").await, &dark())?;
    let system = show("system").await;
    let on_this_system = if system["system"] == "dark" { dark() } else { light() };
    expect("chosen system", &system, &on_this_system)
}

#[component]
fn Page() -> Element {
    use_hook(unseen::keep_running);
    let seen = use_context::<Seen>();
    use_context_provider(|| {
        let mut layout = Layout::default();
        layout.open(WindowId(0), Subject::Home, Opening::Tab);
        layout.show_tab(WindowId(0), 0);
        Signal::new(layout)
    });
    use_context_provider(|| Signal::new(Data::fixture()));
    use_context_provider(|| Templates::new(templates()).unwrap_or_else(|missing| panic!("the fixture has {missing}")));
    let clock = use_hook(|| World::fake().clock);
    use_context_provider(|| Arc::new(clock.clone()) as Arc<dyn Clock>);
    use_context_provider(|| Arc::new(clock.clone()) as Arc<dyn Timers>);
    use_context_provider(|| TimeZone::UTC);
    use_context_provider(|| ports(&clock));
    let asks = use_hook(|| Rc::new(OneAsk::default()));
    use_context_provider(|| asks.clone() as Rc<dyn CaptureAsks>);
    use_context_provider(|| Rc::new(WindowCamera { window: dioxus::desktop::window() }) as Rc<dyn Camera>);
    use_future(move || {
        let (seen, asks) = (seen.clone(), asks.clone());
        async move {
            match check(seen, asks).await {
                Ok(()) => {
                    println!("the sheet reached the window");
                    exit(0)
                }
                Err(why) => {
                    eprintln!("the sheet did not reach the window: {why}");
                    exit(1)
                }
            }
        }
    });
    rsx! {
        Window { id: WindowId(0) }
        div { "data-probe": "", style: "position: fixed; bottom: 0; opacity: 0",
            textarea {}
            input {}
            select {}
            Face { callsign: "probe", scarf: "probe", edition: Edition::Sage, resolved: Resolved { dot: Dot::None, pose: Pose::Quiet, word: String::new() } }
        }
    }
}

fn main() {
    let under = tempfile::tempdir().unwrap_or_else(|error| panic!("a temp folder: {error}"));
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap_or_else(|error| panic!("a runtime: {error}"));
    let world = World::real();
    let watching = world.clone();
    let seen = Seen::default();
    let last_seen = seen.clone();
    runtime.spawn(async move {
        eprintln!("{}", overran(&watching, GIVE_UP_AFTER, last_seen).await);
        exit(1);
    });
    let install = Install::under(under.path());
    let config = runtime.block_on(desktop_config(&install, world.files));
    let _entered = runtime.enter();
    dioxus::LaunchBuilder::desktop().with_cfg(unseen::unseen(config)).with_context(seen).launch(Page);
}
