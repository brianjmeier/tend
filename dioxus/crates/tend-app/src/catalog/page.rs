//! A page an agent filled a region with: its HTML in a frame sandboxed to run no script, submit no
//! form, open nothing and fetch nothing, each `<pre class="mermaid">` in it drawn by merman in
//! place; or its markdown drawn as prose. The frame fills the region with no pan or zoom; the
//! page's own ids and `data-board-*` attributes stay on its elements, and the frame is the app's own
//! origin while running no script of its own, so the app measures them for the comments on the page.

use dioxus::prelude::*;
use merman::{OperationControl, RenderOutput, RenderRequest, Renderer, SvgRequest};
use serde::Deserialize;
use tend_view::{Data, PageBody, PageId, RegionId};
use tend_wire::next::Prose;

use super::comments::place::Rect;
use super::comments::{Anchor, Comments};
use super::prose::ShowProse;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PageView {
    pub page: PageId,
    pub body: PageBody,
}

/// Every fetch refused (images and fonts only as data), no form sent anywhere, no base moved.
const POLICY: &str = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'";
/// A reading column in the person's light or dark.
const STYLE: &str =
    "html{color-scheme:light dark;font:16px/1.5 system-ui,sans-serif}body{max-width:680px;margin:0 auto;padding:16px}svg{max-width:100%;height:auto}";

#[component]
pub fn Page(page: PageView) -> Element {
    match page.body {
        PageBody::Html(html) => {
            let document = format!(
                r#"<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="{POLICY}"><style>{STYLE}</style></head><body>{}</body></html>"#,
                diagrams(&html)
            );
            rsx! {
                div { "data-view": "page",
                    iframe { "sandbox": "allow-same-origin", title: "{page.page}", srcdoc: document }
                }
            }
        }
        PageBody::Markdown(markdown) => rsx! {
            div { "data-view": "page",
                ShowProse { entry: Prose { markdown } }
            }
        },
    }
}

/// The catalog's page entry: the page its session drew, from the app's data, or a note saying it
/// is not here yet.
#[component]
pub fn ShowPage(entry: tend_wire::next::Page) -> Element {
    let data = use_context::<Signal<Data>>();
    let drawn = data.read().pages.iter().find(|drawn| drawn.session == entry.session && drawn.page == entry.page).map(|drawn| drawn.body.clone());
    let region = try_use_context::<RegionId>();
    let anchors = use_anchors(entry.clone());
    match drawn {
        Some(body) => rsx! {
            div { "data-page-of": "{entry.session}",
                Page { page: PageView { page: entry.page, body: body.clone() } }
                if let (Some(region), PageBody::Html(_)) = (region, body) {
                    Comments { region, anchors: anchors() }
                }
            }
        },
        None => rsx! {
            div { "data-view": "page", role: "note", "The page {entry.page} is not here yet." }
        },
    }
}

/// An element comments can sit on, as the app's own script measured it in the frame.
#[derive(Debug, Deserialize)]
struct Measured {
    element: String,
    text: String,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
}

/// Sends the frame's elements with an id or a `data-board-*` attribute, on each load, resize and
/// scroll. It runs in the app, not the page: the frame is the app's origin but runs no script.
const MEASURE: &str = r#"
const frame = document.querySelector('[data-page-of="SESSION"] iframe[title="PAGE"]');
const measure = () => {
  const page = frame && frame.contentDocument;
  if (!page) return;
  const anchors = [];
  for (const el of page.querySelectorAll('[id], [data-board-session], [data-board-link], [data-board-station]')) {
    const board = [...el.attributes].find((attr) => attr.name.startsWith('data-board-'));
    const element = el.id ? '#' + CSS.escape(el.id) : '[' + board.name + '="' + CSS.escape(board.value) + '"]';
    const at = el.getBoundingClientRect();
    anchors.push({ element, text: (el.textContent || '').trim().slice(0, 120), x: at.x, y: at.y, w: at.width, h: at.height });
  }
  dioxus.send(anchors);
};
if (frame) {
  frame.addEventListener('load', () => {
    measure();
    frame.contentDocument.addEventListener('scroll', measure, { passive: true, capture: true });
  });
  new ResizeObserver(measure).observe(frame);
  measure();
}
"#;

/// The anchors of the page `entry` names, as the frame last measured them; none until it has.
fn use_anchors(entry: tend_wire::next::Page) -> Signal<Vec<Anchor>> {
    let mut anchors = use_signal(Vec::new);
    use_future(move || {
        let entry = entry.clone();
        async move {
            // The script is the constant above; ids pass the id grammar, so neither leaves its quotes.
            let mut measuring = document::eval(&MEASURE.replace("SESSION", &entry.session.to_string()).replace("PAGE", &entry.page.to_string()));
            while let Ok(measured) = measuring.recv::<Vec<Measured>>().await {
                let anchored = measured.into_iter().map(|m| Anchor {
                    session: entry.session.clone(),
                    page: entry.page.clone(),
                    bounds: Rect { x: m.x, y: m.y, w: m.w, h: m.h },
                    element: m.element,
                    text: m.text,
                });
                anchors.set(anchored.collect());
            }
        }
    });
    anchors
}

/// `html` with each `<pre class="mermaid">` merman can read turned into a `div` holding its
/// diagram, the tag's attributes kept; anything else as written.
fn diagrams(html: &str) -> String {
    let lower = html.to_ascii_lowercase();
    let mut drawn = String::with_capacity(html.len());
    let mut at = 0;
    while let Some(start) = next_pre(&lower, at) {
        let Some(open) = lower[start..].find('>').map(|end| start + end + 1) else { break };
        let Some(close) = lower[open..].find("</pre>").map(|end| open + end) else { break };
        drawn.push_str(&html[at..start]);
        match mermaid(&lower[start..open]).then(|| svg(&unescape(&html[open..close]))).flatten() {
            Some(svg) => {
                drawn.push_str("<div");
                drawn.push_str(&html[start + "<pre".len()..open]);
                drawn.push_str(&svg);
                drawn.push_str("</div>");
            }
            None => drawn.push_str(&html[start..close + "</pre>".len()]),
        }
        at = close + "</pre>".len();
    }
    drawn.push_str(&html[at..]);
    drawn
}

/// Where the next `<pre>` element opens at or after `from` in lowercased `html`, passing over
/// elements whose names only start with `pre`.
fn next_pre(html: &str, from: usize) -> Option<usize> {
    html[from..]
        .match_indices("<pre")
        .map(|(found, _)| from + found)
        .find(|start| html.as_bytes().get(start + "<pre".len()).is_some_and(|after| after.is_ascii_whitespace() || *after == b'>'))
}

/// Whether a lowercased `<pre …>` tag's class list names `mermaid`.
fn mermaid(tag: &str) -> bool {
    let class = tag.split_once("class=").map(|(_, rest)| rest.trim_start_matches(['"', '\'']).split(['"', '\'']).next().unwrap_or_default());
    class.is_some_and(|class| class.split_ascii_whitespace().any(|word| word == "mermaid"))
}

fn unescape(source: &str) -> String {
    source.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&")
}

fn svg(source: &str) -> Option<String> {
    match Renderer::new().render(RenderRequest::svg(source, OperationControl::new(), SvgRequest::default())) {
        Ok(RenderOutput::Svg(Some(svg))) => Some(svg.svg().to_owned()),
        _ => None,
    }
}
