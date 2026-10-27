use serde::Deserialize;
use wasm_bindgen::prelude::*;

#[derive(Deserialize)]
#[serde(untagged)]
enum Anchor {
    Shape { shape: String },
    Point { x: f64, y: f64 },
}

#[derive(Deserialize)]
struct Point {
    x: f64,
    y: f64,
}

#[derive(Deserialize)]
struct Bounds {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum Shape {
    Html { id: String, #[serde(flatten)] at: Bounds, html: String },
    Rect { id: String, #[serde(flatten)] at: Bounds, text: Option<String> },
    Ellipse { id: String, #[serde(flatten)] at: Bounds, text: Option<String> },
    Diamond { id: String, #[serde(flatten)] at: Bounds, text: Option<String> },
    Text { id: String, x: f64, y: f64, text: String },
    Arrow { id: String, from: Anchor, to: Anchor, points: Option<Vec<Point>>, text: Option<String> },
    Line { id: String, from: Anchor, to: Anchor, text: Option<String> },
    Path { id: String, points: Vec<Point> },
    Mermaid { id: String, #[serde(flatten)] at: Bounds, source: String },
}

#[derive(Deserialize)]
struct Board {
    shapes: Vec<Shape>,
}

#[derive(Deserialize)]
struct Session {
    id: String,
    callsign: String,
    #[serde(rename = "displayName")]
    display_name: String,
    boards: Option<std::collections::BTreeMap<String, Board>>,
}

#[derive(Deserialize)]
struct Snapshot {
    sessions: Vec<Session>,
}

#[wasm_bindgen]
pub fn cross_only(frame: &str) -> u32 {
    frame.len() as u32
}

#[wasm_bindgen]
pub fn decode_bytes_ignored(frame: &[u8]) -> Result<(), JsError> {
    serde_json::from_slice::<serde::de::IgnoredAny>(frame)?;
    Ok(())
}

#[wasm_bindgen]
pub fn decode_ignored(frame: &str) -> Result<(), JsError> {
    serde_json::from_str::<serde::de::IgnoredAny>(frame)?;
    Ok(())
}

#[wasm_bindgen]
pub fn decode_value(frame: &str) -> Result<u32, JsError> {
    let v: serde_json::Value = serde_json::from_str(frame)?;
    Ok(v["sessions"].as_array().map_or(0, |s| s.len() as u32))
}

#[wasm_bindgen]
pub fn decode_shape_count(frame: &[u8]) -> Result<u32, JsError> {
    let snapshot: Snapshot = serde_json::from_slice(frame)?;
    Ok(snapshot
        .sessions
        .iter()
        .flat_map(|s| s.boards.iter().flat_map(|b| b.values()))
        .map(|b| b.shapes.len() as u32)
        .sum())
}
