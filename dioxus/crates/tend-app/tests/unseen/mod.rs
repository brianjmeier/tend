//! A window nobody sees and that WebKit keeps running: under every other window, never active, never
//! under the pointer, and with its occlusion detection off, because a page WebKit counts as hidden
//! has its timers throttled within a second and stopped within seconds. Only the gate and the driven
//! window carry this, never the shipped app. Occlusion detection is a private WebKit switch.

use dioxus::desktop::tao::event_loop::EventLoopBuilder;
use dioxus::desktop::tao::platform::macos::{ActivationPolicy, EventLoopExtMacOS};
use dioxus::desktop::wry::WebViewExtMacOS;
use dioxus::desktop::{Config, LogicalSize};
use dioxus::document::{self, EvalError};
use serde_json::Value;
use tend_app::desktop::shell::{FIRST, chrome};

/// `config` with its window below all others and an app that never comes forward.
pub fn unseen(config: Config) -> Config {
    let window = chrome().with_inner_size(LogicalSize::new(FIRST.width, FIRST.height)).with_focused(false).with_always_on_bottom(true);
    let mut event_loop = EventLoopBuilder::with_user_event().build();
    event_loop.set_activation_policy(ActivationPolicy::Prohibited);
    event_loop.set_activate_ignoring_other_apps(false);
    config.with_window(window).with_event_loop(event_loop)
}

/// What the page answers `script`. Dioxus lets an eval's channel go as it answers, and once the page
/// collects it Rust drops the eval, so an answer not yet polled is lost as `EvalError::Finished`:
/// holding the channel in the page keeps the answer.
pub async fn ask(script: &str) -> Result<Value, EvalError> {
    document::eval(&format!("(window.held ??= []).push(dioxus);\n{script}")).join().await
}

/// Keeps this window's page running: call it on the root's first render, before the page goes hidden.
pub fn keep_running() {
    let window = dioxus::desktop::window();
    let webview = window.webview.webview();
    // SAFETY: every WKWebView answers this selector, and a root's first render is on the main thread.
    unsafe {
        let () = objc2::msg_send![&*webview, _setWindowOcclusionDetectionEnabled: false];
    }
    if let Err(why) = window.window.set_ignore_cursor_events(true) {
        eprintln!("the window still takes the pointer: {why}");
    }
}
