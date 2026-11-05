//! The Ogidoc page drawn on the Builder's board, as `design/system/16-ogidoc.html` draws it: whose
//! turn it is, the last turn, the plan's lines with their marks, its choices, its boxes and its
//! threads. Each plan line is an element the person comments on: `#line-N`, or `#box-B-N` in a box.

use std::fmt::Write;

use crate::snapshot::{Line, Snapshot};

/// Whether Ogidoc's server still runs for the Builder, and why not when it stopped.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Standing {
    Running,
    Stopped { reason: String },
}

const STYLE: &str = "<style>
:root{--ink:#292430;--muted:#6e6676;--line:#e7e2e9;--turn:#f0edf2;--green:#3d7653;--amber:#8f641e;--amber-wash:#f7f0e4;--red:#a64743;--red-wash:#f6e8e6;--accent:#68547e}
@media (prefers-color-scheme:dark){:root{--ink:#f0ebf2;--muted:#c2b9cb;--line:#3f3846;--turn:#36303d;--green:#9fcaa5;--amber:#d9bf86;--amber-wash:#33291a;--red:#eaa9a5;--red-wash:#3a2324;--accent:#cdbfe1}}
.og{display:grid;gap:12px;font-size:13.5px;line-height:1.5;color:var(--ink)}
.og .bar{display:grid;gap:2px;padding:10px 12px;border-radius:8px;background:var(--turn)}
.og .bar.you{background:var(--amber-wash)}.og .bar.stopped{background:var(--red-wash)}
.og .who{font-size:15px;font-weight:600}
.og .bar.you .who{color:var(--amber)}.og .bar.work .who{color:var(--green)}.og .bar.stopped .who{color:var(--red)}
.og .sub,.og .by,.og .act{color:var(--muted);font-size:12px}
.og .err{color:var(--red)}
.og h4{font-size:14px;font-weight:600;margin:0}.og h4 span{font-weight:500;color:var(--muted);font-size:12px;margin-left:6px}
.og section{display:grid;gap:2px}
.og .l{display:grid;grid-template-columns:5.5em minmax(0,1fr);gap:8px;font:12.5px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace}
.og .k{color:var(--muted);font-size:11px}.og .k.built{color:var(--green)}.og .k.stale{color:var(--amber)}.og .k.prop{color:var(--accent)}
.og .t{white-space:pre-wrap;min-width:0}.og .t.prop{font-style:italic;color:var(--accent)}
.og .c{margin-left:6.2em;font-size:12px;color:var(--muted)}.og .c b{color:var(--ink);font-weight:600}
.og .th{border-top:1px solid var(--line);padding-top:6px;display:grid;gap:2px}
</style>";

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// The mark beside a line, and the class it wears.
fn mark(line: &Line) -> (&'static str, &'static str) {
    match (line.kind.as_deref(), line.status.as_deref()) {
        (Some("proposal"), _) => ("proposed", "prop"),
        (_, Some("built")) => ("built", "built"),
        (_, Some("stale")) => ("to build", "stale"),
        _ => ("", ""),
    }
}

fn line_row(html: &mut String, id: &str, line: &Line) {
    let (word, class) = mark(line);
    let text = if class == "prop" { "t prop" } else { "t" };
    let _ = write!(html, r#"<div class="l"><span class="k {class}">{word}</span><span class="{text}" id="{id}">{}</span></div>"#, escape(&line.text));
}

/// The bar's words and its class: whose turn it is.
fn whose_turn(snapshot: &Snapshot, standing: &Standing, callsign: &str) -> (String, &'static str) {
    match standing {
        Standing::Stopped { .. } => ("Ogidoc stopped".to_owned(), "stopped"),
        Standing::Running if snapshot.finished => ("The plan is built and removed".to_owned(), ""),
        Standing::Running if snapshot.working => (format!("{callsign} is taking turn {}", snapshot.turn), "work"),
        Standing::Running if snapshot.done => (format!("The plan is built · turn {}", snapshot.turn), ""),
        Standing::Running => (format!("Your turn · turn {}", snapshot.turn), "you"),
    }
}

/// The whole page for `snapshot`, drawn for `callsign`.
pub fn html(snapshot: &Snapshot, standing: &Standing, callsign: &str) -> String {
    let mut html = String::from(STYLE);
    let (who, class) = whose_turn(snapshot, standing, callsign);
    let _ = write!(
        html,
        r#"<div class="og"><div class="bar {class}"><span class="who">{}</span><span class="sub">{} · {}</span></div>"#,
        escape(&who),
        escape(&snapshot.name),
        escape(&snapshot.plan_path)
    );
    if let Standing::Stopped { reason } = standing {
        let _ = write!(html, r#"<div class="err">{} Ask {} to start it again.</div>"#, escape(reason), escape(callsign));
    }
    if let Some(last) = &snapshot.last {
        let commit = last.commit.as_deref().map_or_else(|| "no commit".to_owned(), |commit| format!("commit {}", commit.chars().take(7).collect::<String>()));
        let summary = if last.summary.is_empty() { String::new() } else { format!(" · {}", escape(&last.summary)) };
        let _ = write!(html, "<div>Last turn: {}{summary}</div>", escape(&commit));
        if let Some(error) = &last.error {
            let _ = write!(html, r#"<div class="err">The last turn failed: {}</div>"#, escape(error));
        }
    }
    if snapshot.working {
        for step in snapshot.activity.iter().rev().take(3).rev() {
            let _ = write!(html, r#"<div class="act">{}</div>"#, escape(step));
        }
    }
    if !snapshot.finished {
        let _ = write!(html, "<section><h4>{}</h4>", escape(&snapshot.plan_path));
        for (at, line) in snapshot.lines.iter().enumerate() {
            line_row(&mut html, &format!("line-{at}"), line);
            for choice in snapshot.choices.iter().filter(|choice| choice.line == at) {
                let options: Vec<String> = choice
                    .options
                    .iter()
                    .enumerate()
                    .map(|(index, option)| {
                        let words = escape(option.iter().map(|line| line.text()).collect::<Vec<_>>().join(" / ").trim());
                        if index == choice.current { format!("<b>▸ {words}</b>") } else { words }
                    })
                    .collect();
                let _ = write!(html, r#"<div class="c" id="choice-{}">Choice {}: {}</div>"#, escape(&choice.id), escape(&choice.id), options.join(" · "));
            }
        }
        html.push_str("</section>");
        for (index, plan_box) in snapshot.boxes.iter().enumerate() {
            let status = match plan_box.status.as_str() {
                "built" => "built",
                "stale" => "to build",
                other => other,
            };
            let _ = write!(html, r#"<section id="box-{index}"><h4>{} <span>{}</span></h4>"#, escape(&plan_box.name), escape(status));
            for (at, line) in plan_box.lines.iter().enumerate() {
                line_row(&mut html, &format!("box-{index}-{at}"), line);
            }
            html.push_str("</section>");
        }
    }
    if !snapshot.threads.is_empty() {
        html.push_str("<section><h4>Comments</h4>");
        for thread in &snapshot.threads {
            let resolved = if thread.resolved { " · resolved" } else { "" };
            let _ = write!(html, r#"<div class="th"><span class="by">Line {}{resolved}</span>"#, thread.line + 1);
            for message in &thread.messages {
                let who = if message.by == "a" { escape(callsign) } else { "You".to_owned() };
                let _ = write!(html, "<div><b>{who}:</b> {}</div>", escape(&message.text));
            }
            html.push_str("</div>");
        }
        html.push_str("</section>");
    }
    html.push_str("</div>");
    html
}

/// The plan line a comment on `element` is about, and the words it opens with in Ogidoc: a line
/// of a box is named in them, as Ogidoc pins a thread to a plan line only.
pub fn pin_of(element: &str, snapshot: &Snapshot) -> (usize, String) {
    let last = snapshot.lines.len().saturating_sub(1);
    if let Some(line) = element.strip_prefix("#line-").and_then(|at| at.parse::<usize>().ok()) {
        return (line.min(last), String::new());
    }
    let in_box =
        element.strip_prefix("#box-").and_then(|rest| rest.split_once('-')).and_then(|(b, at)| Some((b.parse::<usize>().ok()?, at.parse::<usize>().ok()?)));
    match in_box.and_then(|(b, at)| snapshot.boxes.get(b).map(|plan_box| (plan_box, at))) {
        Some((plan_box, at)) => (0, format!("On {} line {}: ", plan_box.name, at + 1)),
        None => (0, String::new()),
    }
}
