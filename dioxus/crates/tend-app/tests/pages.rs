//! A14 pages: a region filled with an agent's HTML page, sandboxed in a frame that runs no script
//! and fetches nothing, Mermaid inside it drawn by merman, or with markdown drawn as prose.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render};
use tend_app::catalog::page::{Page, PageProps, PageView};
use tend_app::catalog::{Show, ShowProps};
use tend_view::{BoardPath, PageBody, SessionId, View};
use tend_wire::next::PageId;

fn page(body: PageBody) -> El {
    render(Page, PageProps { page: PageView { page: PageId::parse("report").unwrap(), body } }, BoardPath::home())
}

fn html(source: &str) -> El {
    page(PageBody::Html(source.to_owned()))
}

/// The document the page's frame holds.
fn framed(page: &El) -> String {
    let frames = page.tagged("iframe");
    assert_eq!(frames.len(), 1, "a page is drawn in exactly one frame");
    frames[0].attr("srcdoc").unwrap().to_owned()
}

#[test]
fn an_html_page_is_drawn_in_a_frame_that_runs_no_script() {
    let shown = html("<h1>Refund webhook</h1><p>2 of 6 steps shipped</p>");

    let frame = shown.tagged("iframe")[0];
    assert_eq!(
        frame.attr("sandbox"),
        Some("allow-same-origin"),
        "no scripts, forms, popups or top navigation; the app's origin only so the app can measure its elements for comments"
    );
    assert!(framed(&shown).contains("<h1>Refund webhook</h1><p>2 of 6 steps shipped</p>"));
}

// A contract pin: the frame's policy is read by WebKit, which `cargo test` cannot run; a WebKit
// run proves the fetches it blocks.
#[test]
fn the_frame_fetches_nothing_and_submits_nowhere() {
    let document = framed(&html(r#"<img src="https://tracker.example/p.png"><form action="https://x.example"></form>"#));

    let policy = document.split("Content-Security-Policy\" content=\"").nth(1).unwrap().split('"').next().unwrap();
    for rule in ["default-src 'none'", "img-src data:", "font-src data:", "form-action 'none'", "base-uri 'none'"] {
        assert!(policy.contains(rule), "{rule} missing from {policy}");
    }
    assert!(!policy.contains("script-src"), "{policy}");
    assert!(document.find("Content-Security-Policy").unwrap() < document.find("tracker.example").unwrap(), "the policy comes before the page");
}

#[test]
fn the_frame_is_named_by_its_page_for_screen_readers() {
    assert_eq!(html("<p>hi</p>").tagged("iframe")[0].attr("title"), Some("report"));
}

#[test]
fn a_mermaid_block_in_a_page_is_drawn_as_a_diagram_in_place_keeping_its_id() {
    let document = framed(&html(
        r#"<h2>Flow</h2><pre class="mermaid" id="flow">flowchart LR
  ask[Ask] --&gt; build[Build]</pre><p>after</p>"#,
    ));

    let diagram = document.split(r#"id="flow""#).nth(1).expect("the diagram keeps its id");
    assert!(diagram.contains("<svg"), "{document}");
    assert!(diagram.contains("Ask") && diagram.contains("Build"), "{document}");
    assert!(!document.contains("<pre"), "{document}");
    assert!(document.find("<h2>Flow</h2>").unwrap() < document.find("<svg").unwrap());
    assert!(document.find("<svg").unwrap() < document.find("<p>after</p>").unwrap());
}

#[test]
fn a_block_merman_cannot_read_and_any_other_pre_stay_as_written() {
    let source = r#"<pre class="mermaid">just words</pre><pre class="code">fn x() {}</pre><preview>kept</preview>"#;

    let document = framed(&html(source));

    assert!(document.contains(source), "{document}");
    assert!(!document.contains("<svg"));
}

#[test]
fn an_element_named_like_pre_does_not_hide_the_diagram_after_it() {
    let document = framed(&html(
        r#"<preview>kept</preview><pre class="mermaid">flowchart LR
  ask[Ask] --&gt; build[Build]</pre>"#,
    ));

    assert!(document.contains("<preview>kept</preview>"), "{document}");
    assert!(document.contains("<svg"), "{document}");
}

#[test]
fn a_pages_elements_keep_their_ids_and_board_anchors_for_comments() {
    let anchored = r#"<h2 id="plan" data-board-session="s-quiet-heron">Plan</h2><p data-board-link="b-notes" data-board-station="workspace">Notes</p>"#;

    assert!(framed(&html(anchored)).contains(anchored));
}

#[test]
fn a_markdown_page_is_drawn_as_prose_with_its_raw_html_as_text() {
    let shown = page(PageBody::Markdown("# Plan\n\n2 of 6 **shipped**\n\n<script>alert(1)</script>".to_owned()));

    assert!(shown.tagged("iframe").is_empty());
    assert_eq!(shown.tagged("h1")[0].words(), "Plan");
    assert_eq!(shown.tagged("strong")[0].words(), "shipped");
    assert!(shown.tagged("script").is_empty());
    assert!(shown.words().contains("<script>alert(1)</script>"));
}

// traces: A14 not "The SVG shape canvas, `board.patch` shape ops, the arrow router"
#[test]
fn a_page_fills_its_region_with_no_canvas_shapes_or_zoom_around_it() {
    let shown = html(
        r#"<pre class="mermaid">flowchart LR
  a --&gt; b</pre>"#,
    );

    let region = shown.with("data-view")[0];
    assert_eq!(region.attr("data-view"), Some("page"));
    assert_eq!(region.children.iter().map(|el| el.tag).collect::<Vec<_>>(), ["iframe"], "the frame alone fills the region");
    assert!(shown.tagged("svg").is_empty(), "the diagram lives inside the page, never on a canvas of the board's own");
    assert!(shown.all().iter().all(|el| el.tag != "button"), "no pan or zoom control");
}

fn entry(session: &str, page: &str) -> El {
    let entry = View::Page(tend_wire::next::Page { session: SessionId::parse(session).unwrap(), page: PageId::parse(page).unwrap() });
    render(Show, ShowProps { view: entry }, BoardPath::home())
}

#[test]
fn a_page_entry_draws_the_html_page_its_session_drew() {
    let shown = entry("s-quiet-heron", "report");

    assert_eq!(shown.tagged("iframe")[0].attr("title"), Some("report"));
    assert!(framed(&shown).contains("<h1>Why the refund webhook stalled</h1>"), "{}", framed(&shown));
}

#[test]
fn a_page_entry_draws_the_markdown_page_its_session_drew_as_prose() {
    let shown = entry("s-calm-otter", "refund-timing");

    assert!(shown.tagged("iframe").is_empty());
    assert_eq!(shown.tagged("h1")[0].words(), "Refund timing");
}

#[test]
fn a_page_entry_finds_its_page_by_its_session_and_its_id_both() {
    let shown = entry("s-quiet-heron", "refund-timing");

    assert_eq!(shown.with("data-view")[0].words(), "The page refund-timing is not here yet.", "calm-otter drew that page, not quiet-heron");
}

#[test]
fn a_page_entry_the_app_holds_no_page_for_says_so_instead_of_a_blank_region() {
    let shown = entry("s-quiet-heron", "summary");

    let note = shown.with("data-view")[0];
    assert_eq!((note.attr("data-view"), note.attr("role")), (Some("page"), Some("note")));
    assert_eq!(note.words(), "The page summary is not here yet.");
}
