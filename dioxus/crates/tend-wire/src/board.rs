use std::collections::BTreeMap;

use serde::Deserialize;

use crate::stream::BuildId;

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum BoardEvent {
    Hello {
        #[serde(rename = "buildId")]
        build_id: BuildId,
        #[serde(rename = "artifactGeneration")]
        artifact_generation: Option<serde_json::Value>,
    },
    Status {
        status: String,
    },
    Snapshot {
        snapshot: Snapshot,
    },
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Snapshot {
    pub revision: u64,
    pub stations: Vec<Station>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Station {
    pub id: String,
    pub title: String,
    pub sessions: Vec<Session>,
    #[serde(default)]
    pub boards: BTreeMap<String, Board>,
    pub draw: serde_json::Value,
    pub frame: Option<Frame>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Frame {
    pub kind: String,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: String,
    pub callsign: String,
    pub display_name: String,
    pub subtitle: Option<String>,
    pub alive: bool,
    pub machine: String,
    /// What its conversation said last, as one line of plain words.
    #[serde(default)]
    pub last_line: Option<String>,
    pub conversation: Option<ConversationSummary>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationSummary {
    pub status: String,
    pub revision: u64,
    pub epoch: u64,
    pub program: String,
    pub status_line: Option<String>,
    pub question: Option<String>,
    #[serde(default)]
    pub boards: BTreeMap<String, Board>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Board {
    pub name: Option<String>,
    pub revision: u64,
    pub shapes: Vec<Shape>,
    #[serde(default)]
    pub selection: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Shape {
    Rect(BoxShape),
    Ellipse(BoxShape),
    Diamond(BoxShape),
    Text(TextShape),
    Arrow(LineShape),
    Line(LineShape),
    Path(PathShape),
    Html(HtmlShape),
    Mermaid(MermaidShape),
    File(FileShape),
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(untagged)]
pub enum Anchor {
    Shape(String),
    Point(Point),
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct BoxShape {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct TextShape {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct LineShape {
    pub id: String,
    pub from: Anchor,
    pub to: Anchor,
    #[serde(default)]
    pub points: Vec<Point>,
    pub text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct PathShape {
    pub id: String,
    pub points: Vec<Point>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct HtmlShape {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub html: String,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct MermaidShape {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct FileShape {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub source: FileSource,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct FileSource {
    pub machine: String,
    pub root: String,
    pub path: String,
}
