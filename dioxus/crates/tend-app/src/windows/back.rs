//! The system's back: the page's history stands one entry for each board below Home, so the phone's
//! back gesture and an Android's back press go up the path as the title's back press does.

use dioxus::document;
use dioxus::prelude::*;

use super::{Layout, WindowId};

/// Holds the history at the depth it is told; a back the person made answers the depth it reached.
const HISTORY: &str = include_str!("back.js");

/// Keeps the page's history level with `window`'s focused path, and rises the path on a system back.
pub fn use_system_back(mut layout: Signal<Layout>, window: WindowId) {
    let history = use_hook(|| document::eval(HISTORY));
    let telling = history;
    use_effect(move || {
        let depth = layout.read().focused(window).map_or(0, |path| path.subjects().len() - 1);
        // A page gone has no history left to hold.
        let _ = telling.send(depth);
    });
    use_future(move || {
        let mut heard = history;
        async move {
            while let Ok(depth) = heard.recv::<usize>().await {
                let now = layout.peek().focused(window).map_or(0, |path| path.subjects().len() - 1);
                if depth < now {
                    layout.write().rise_to(window, depth);
                } else {
                    // A forward swipe has no board to reach: the history goes back to where the path is.
                    let _ = heard.send(now);
                }
            }
        }
    });
}
