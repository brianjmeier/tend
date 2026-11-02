//! A real window from the app's own config: the compiled sheet reaches its page, the fonts load and
//! `data-appearance` paints from the setting and the system. Headless checks hid a page with no
//! sheet at all, so this one asks the webview what it computed.

use std::process::exit;
use std::sync::Arc;
use std::time::Duration;

use dioxus::prelude::*;
use serde_json::{Value, json};
use tend_app::desktop::overran;
use tend_app::desktop::shell::desktop_config;
use tend_app::desktop::standing::shows;
use tend_world::{Install, World};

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

async fn check() -> Result<(), String> {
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
    rsx! { p { "Checking the sheet" } }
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
