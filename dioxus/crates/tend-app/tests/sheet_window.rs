//! A real window from the app's own config: the compiled sheet reaches its page, the fonts load and
//! `data-appearance` paints from the setting and the system. Headless checks hid a page with no
//! sheet at all, so this one asks the webview what it computed. It also lays the real window out on
//! C8's fixture: boards fill it, tabs clear the traffic lights, and a face's sprite decodes from a
//! binary run by hand.

use std::process::exit;
use std::sync::Arc;
use std::time::Duration;

use dioxus::prelude::*;
use serde_json::{Value, json};
use tend_app::desktop::overran;
use tend_app::desktop::shell::desktop_config;
use tend_app::desktop::standing::shows;
use tend_app::face::{Edition, Face};
use tend_app::fixture::ports;
use tend_app::windows::{Layout, Window, WindowId};
use tend_view::fixture::templates;
use tend_view::{Data, Dot, Pose, Resolved, Templates};
use tend_world::{Clock, Install, World};

const GIVE_UP_AFTER: Duration = Duration::from_secs(60);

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
const regions = [...document.querySelectorAll('[data-region]')].map((region) => region.getBoundingClientRect());
const overlapping = regions.some((a, n) => regions.slice(n + 1).some((b) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
const sprite = style('[data-sprite]').backgroundImage.slice(5, -2);
const atlas = new Image();
atlas.src = sprite;
await atlas.decode();
return {
  scrolls: document.documentElement.scrollHeight > innerHeight,
  height: innerHeight,
  board: box('[data-board]').bottom,
  grid: box('[data-grid]').bottom,
  tab: box('[data-tab]').left,
  clear: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--lights-clear')),
  regions: regions.length,
  overlapping,
  atlas: atlas.naturalWidth,
};
";

fn light() -> Value {
    json!({ "appearance": "light", "ink": "#292430", "background": "rgb(255, 254, 253)", "color": "rgb(41, 36, 48)" })
}

fn dark() -> Value {
    json!({ "appearance": "dark", "ink": "#f0ebf2", "background": "rgb(38, 34, 43)", "color": "rgb(240, 235, 242)" })
}

async fn read() -> Value {
    document::eval(READ).join::<Value>().await.unwrap_or_else(|error| panic!("the page did not answer: {error}"))
}

async fn show(mode: &str) -> Value {
    document::eval(&shows(mode)).join::<bool>().await.unwrap_or_else(|error| panic!("the page refused {mode}: {error}"));
    read().await
}

/// What a window must hold to be judged by eye: `page` as `LAID_OUT` read it.
fn laid_out(page: &Value) -> Result<(), String> {
    let number = |key: &str| page[key].as_f64().unwrap_or(f64::NAN);
    let held = [
        ("the page itself does not scroll", page["scrolls"] == false),
        ("the board reaches the window's foot", number("board") == number("height")),
        ("the grid fills its board", number("grid") >= number("board")),
        ("the first tab clears the traffic lights", number("clear") >= 74.0 && number("tab") >= number("clear")),
        ("the template's areas hold", number("regions") > 1.0 && page["overlapping"] == false),
        ("the sprite decodes", number("atlas") == 480.0),
    ];
    match held.iter().find(|(_, held)| !held) {
        Some((what, _)) => Err(format!("{what}: {page}")),
        None => Ok(()),
    }
}

async fn check() -> Result<(), String> {
    let page = document::eval(LAID_OUT).join::<Value>().await.map_err(|error| format!("the layout did not read: {error}"))?;
    laid_out(&page)?;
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
    use_context_provider(|| Signal::new(Layout::default()));
    use_context_provider(|| Signal::new(Data::fixture()));
    use_context_provider(|| Templates::new(templates()).unwrap_or_else(|missing| panic!("the fixture has {missing}")));
    let clock = use_hook(|| World::fake().clock);
    use_context_provider(|| Arc::new(clock.clone()) as Arc<dyn Clock>);
    use_context_provider(|| ports(&clock));
    use_future(|| async {
        match check().await {
            Ok(()) => {
                println!("the sheet reached the window");
                exit(0)
            }
            Err(why) => {
                eprintln!("the sheet did not reach the window: {why}");
                exit(1)
            }
        }
    });
    rsx! {
        Window { id: WindowId(0) }
        div { "data-probe": "", style: "position: fixed; bottom: 0; opacity: 0",
            Face { callsign: "probe", scarf: "probe", edition: Edition::Sage, resolved: Resolved { dot: Dot::None, pose: Pose::Quiet, word: String::new() } }
        }
    }
}

fn main() {
    let under = tempfile::tempdir().unwrap_or_else(|error| panic!("a temp folder: {error}"));
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap_or_else(|error| panic!("a runtime: {error}"));
    let world = World::real();
    let watching = world.clone();
    runtime.spawn(async move {
        eprintln!("{}", overran(&watching, GIVE_UP_AFTER, Arc::default()).await);
        exit(1);
    });
    let install = Install::under(under.path());
    let config = runtime.block_on(desktop_config(&install, world.files));
    let _entered = runtime.enter();
    dioxus::LaunchBuilder::desktop().with_cfg(config).launch(Page);
}
