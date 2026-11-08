//! Prose: its markdown walked into elements as the kit's preview draws it. Raw HTML shows as text,
//! a link opens only on a safe scheme, an image shows its alt text, so a draw puts no markup, script
//! or remote fetch on a board.

use comrak::nodes::{AstNode, ListType, NodeValue};
use comrak::{Arena, Options, parse_document};
use dioxus::prelude::*;
use tend_wire::next::Prose;

use crate::kit::tip::{Shows, Tip};

#[component]
pub fn ShowProse(entry: Prose) -> Element {
    let arena = Arena::new();
    let mut options = Options::default();
    options.extension.strikethrough = true;
    options.extension.table = true;
    options.extension.autolink = true;
    options.extension.tasklist = true;
    let document = parse_document(&arena, &entry.markdown, &options);
    rsx! {
        div { "data-view": "prose", {children(document)} }
    }
}

fn children<'a>(node: &'a AstNode<'a>) -> impl Iterator<Item = Element> + 'a {
    node.children().map(draw)
}

/// The kit's `SAFE_HREF`: http(s), mailto, an anchor, or a path with no scheme.
fn safe(href: &str) -> bool {
    let lower = href.to_ascii_lowercase();
    ["http:", "https:", "mailto:", "#", "/", "./", "../"].iter().any(|scheme| lower.starts_with(scheme)) || !(href.is_empty() || href.contains(':'))
}

fn draw<'a>(node: &'a AstNode<'a>) -> Element {
    let inner = || children(node);
    match &node.data().value {
        NodeValue::Paragraph => rsx! { p { {inner()} } },
        NodeValue::Heading(heading) => match heading.level {
            1 => rsx! { h1 { {inner()} } },
            2 => rsx! { h2 { {inner()} } },
            3 => rsx! { h3 { {inner()} } },
            _ => rsx! { h4 { {inner()} } },
        },
        NodeValue::BlockQuote => rsx! { blockquote { {inner()} } },
        NodeValue::CodeBlock(code) => {
            let language = code.info.split_whitespace().next().map(str::to_owned);
            let literal = code.literal.clone();
            rsx! {
                div { "data-code": "",
                    pre { "data-language": language, "{code.literal}" }
                    Tip { words: "Copy the code", keys: None, shows: Shows::Always,
                        press: move |tipped: Vec<Attribute>| rsx! {
                            button {
                                r#type: "button",
                                "data-copy": "",
                                aria_label: "Copy the code",
                                onclick: {
                                    let literal = literal.clone();
                                    move |_| {
                                        // The code reaches the script as a JSON string literal, never as script of its own.
                                        document::eval(&format!("navigator.clipboard.writeText({});", serde_json::Value::from(literal.as_str())));
                                    }
                                },
                                ..tipped,
                                "⧉"
                            }
                        },
                    }
                }
            }
        }
        NodeValue::HtmlBlock(html) => rsx! { pre { "data-html": "", "{html.literal}" } },
        NodeValue::ThematicBreak => rsx! { hr {} },
        NodeValue::List(list) => match list.list_type {
            ListType::Bullet => rsx! { ul { {inner()} } },
            ListType::Ordered => {
                let start = (list.start != 1).then_some(list.start);
                rsx! { ol { start, {inner()} } }
            }
        },
        NodeValue::Item(_) => rsx! { li { {inner()} } },
        NodeValue::TaskItem(task) => {
            let done = task.symbol.is_some();
            rsx! {
                li { "data-task": "",
                    input { r#type: "checkbox", checked: done, readonly: true, aria_label: if done { "done" } else { "to do" } }
                    {inner()}
                }
            }
        }
        NodeValue::Table(_) => {
            let (head, body): (Vec<_>, Vec<_>) = node.children().partition(|row| matches!(row.data().value, NodeValue::TableRow(true)));
            rsx! {
                div { "data-table": "",
                    table {
                        thead { {head.into_iter().map(draw)} }
                        tbody { {body.into_iter().map(draw)} }
                    }
                }
            }
        }
        NodeValue::TableRow(true) => rsx! { tr { for cell in node.children() { th { {children(cell)} } } } },
        NodeValue::TableRow(false) => rsx! { tr { for cell in node.children() { td { {children(cell)} } } } },
        NodeValue::Text(text) => rsx! { "{text}" },
        NodeValue::SoftBreak => rsx! { " " },
        NodeValue::LineBreak => rsx! { br {} },
        NodeValue::Code(code) => rsx! { code { "{code.literal}" } },
        NodeValue::HtmlInline(html) => rsx! { "{html}" },
        NodeValue::Emph => rsx! { em { {inner()} } },
        NodeValue::Strong => rsx! { strong { {inner()} } },
        NodeValue::Strikethrough => rsx! { s { {inner()} } },
        NodeValue::Link(link) if safe(&link.url) => rsx! {
            a { href: "{link.url}", target: "_blank", rel: "noreferrer", {inner()} }
        },
        NodeValue::Link(_) => rsx! { span { "data-link": "", {inner()} } },
        NodeValue::Image(_) => rsx! { span { "data-image": "", "[image: " {inner()} "]" } },
        _ => rsx! { {inner()} },
    }
}
