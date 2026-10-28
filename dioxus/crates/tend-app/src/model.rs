use tend_wire::board::{Anchor, Board, BoxShape, Point, Session, Shape, Snapshot};
use tend_wire::transcript::{Part, Row, Transcript};

const PADDING: f64 = 24.0;

#[derive(Debug, Clone, PartialEq, Default)]
pub struct ViewModel {
    pub sessions: Vec<SessionRow>,
    pub picked: Option<String>,
    pub board: Option<BoardView>,
    pub turns: Vec<Turn>,
    pub problems: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Problems {
    pub board: Option<String>,
    pub transcript: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SessionRow {
    pub id: String,
    pub name: String,
    pub detail: String,
    pub alive: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct BoardView {
    pub name: String,
    pub view_box: String,
    pub shapes: Vec<Drawn>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Drawn {
    pub id: String,
    pub look: Look,
    pub label: Option<Label>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Look {
    Rect { x: f64, y: f64, w: f64, h: f64 },
    Ellipse { cx: f64, cy: f64, rx: f64, ry: f64 },
    Polygon { points: String },
    Polyline { points: String, arrow: bool },
    Placeholder { x: f64, y: f64, w: f64, h: f64 },
    Text,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Label {
    pub x: f64,
    pub y: f64,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Turn {
    pub role: String,
    pub text: String,
}

pub fn view_model(snapshot: Option<&Snapshot>, picked: Option<&str>, transcript: Option<(&str, &Transcript)>, problems: &Problems) -> ViewModel {
    let problems: Vec<String> = [&problems.board, &problems.transcript].into_iter().flatten().cloned().collect();
    let Some(snapshot) = snapshot else {
        return ViewModel { problems, ..ViewModel::default() };
    };
    let sessions: Vec<(&str, &Session)> = snapshot
        .stations
        .iter()
        .flat_map(|station| station.sessions.iter().map(move |session| (station.title.as_str(), session)))
        .collect();
    let chosen = sessions
        .iter()
        .find(|(_, session)| Some(session.id.as_str()) == picked)
        .or(sessions.first())
        .map(|(_, session)| *session);
    let turns = match (chosen, transcript) {
        (Some(session), Some((id, transcript))) if session.id == id => transcript.items.iter().filter_map(turn).collect(),
        _ => Vec::new(),
    };
    ViewModel {
        sessions: sessions
            .iter()
            .map(|(station, session)| SessionRow {
                id: session.id.clone(),
                name: session.display_name.clone(),
                detail: format!("{station} · {}", session.callsign),
                alive: session.alive,
            })
            .collect(),
        picked: chosen.map(|session| session.id.clone()),
        board: chosen.and_then(|session| session.conversation.as_ref()).and_then(|c| c.boards.iter().next()).map(|(id, board)| board_view(id, board)),
        turns,
        problems,
    }
}

fn turn(row: &Row) -> Option<Turn> {
    let text: Vec<String> = row
        .item
        .parts
        .iter()
        .filter_map(|part| match part {
            Part::Text { text } | Part::Note { text, .. } => Some(text.clone()),
            Part::Tool { name, state, .. } => Some(format!("{name} · {state}")),
            Part::Image { .. } => Some("[image]".into()),
            Part::Thinking { .. } | Part::Unknown => None,
        })
        .collect();
    (!text.is_empty()).then(|| Turn { role: row.item.role.clone(), text: text.join("\n") })
}

fn board_view(id: &str, board: &Board) -> BoardView {
    let shapes: Vec<Drawn> = board.shapes.iter().filter_map(|shape| drawn(shape, board)).collect();
    BoardView { name: board.name.clone().unwrap_or_else(|| id.to_string()), view_box: view_box(&board.shapes), shapes }
}

fn drawn(shape: &Shape, board: &Board) -> Option<Drawn> {
    let boxed = |b: &BoxShape, look: Look| Drawn { id: b.id.clone(), look, label: b.text.as_ref().map(|text| centred(b.x, b.y, b.w, b.h, text)) };
    Some(match shape {
        Shape::Rect(b) => boxed(b, Look::Rect { x: b.x, y: b.y, w: b.w, h: b.h }),
        Shape::Ellipse(b) => boxed(b, Look::Ellipse { cx: b.x + b.w / 2.0, cy: b.y + b.h / 2.0, rx: b.w / 2.0, ry: b.h / 2.0 }),
        Shape::Diamond(b) => {
            let (cx, cy) = (b.x + b.w / 2.0, b.y + b.h / 2.0);
            let corners = [Point { x: cx, y: b.y }, Point { x: b.x + b.w, y: cy }, Point { x: cx, y: b.y + b.h }, Point { x: b.x, y: cy }];
            boxed(b, Look::Polygon { points: points(&corners) })
        }
        Shape::Text(t) => Drawn { id: t.id.clone(), look: Look::Text, label: Some(Label { x: t.x, y: t.y, text: t.text.clone() }) },
        Shape::Arrow(l) | Shape::Line(l) => {
            let mut line = vec![anchor(&l.from, board)?];
            line.extend_from_slice(&l.points);
            line.push(anchor(&l.to, board)?);
            let (first, last) = (line[0], line[line.len() - 1]);
            Drawn {
                id: l.id.clone(),
                look: Look::Polyline { points: points(&line), arrow: matches!(shape, Shape::Arrow(_)) },
                label: l.text.as_ref().map(|text| Label { x: (first.x + last.x) / 2.0, y: (first.y + last.y) / 2.0, text: text.clone() }),
            }
        }
        Shape::Path(p) => Drawn { id: p.id.clone(), look: Look::Polyline { points: points(&p.points), arrow: false }, label: None },
        Shape::Html(h) => placeholder(&h.id, h.x, h.y, h.w, h.h, "HTML page"),
        Shape::Mermaid(m) => placeholder(&m.id, m.x, m.y, m.w, m.h, "Mermaid diagram"),
        Shape::File(f) => placeholder(&f.id, f.x, f.y, f.w, f.h, f.source.path.rsplit('/').next().unwrap_or(&f.source.path)),
        Shape::Unknown => return None,
    })
}

fn placeholder(id: &str, x: f64, y: f64, w: f64, h: f64, what: &str) -> Drawn {
    Drawn { id: id.to_string(), look: Look::Placeholder { x, y, w, h }, label: Some(centred(x, y, w, h, what)) }
}

fn centred(x: f64, y: f64, w: f64, h: f64, text: &str) -> Label {
    Label { x: x + w / 2.0, y: y + h / 2.0, text: text.to_string() }
}

fn anchor(anchor: &Anchor, board: &Board) -> Option<Point> {
    match anchor {
        Anchor::Point(point) => Some(*point),
        Anchor::Shape(id) => board.shapes.iter().find_map(|shape| match shape {
            Shape::Rect(b) | Shape::Ellipse(b) | Shape::Diamond(b) if &b.id == id => Some(Point { x: b.x + b.w / 2.0, y: b.y + b.h / 2.0 }),
            _ => None,
        }),
    }
}

fn points(points: &[Point]) -> String {
    points.iter().map(|p| format!("{},{}", p.x, p.y)).collect::<Vec<_>>().join(" ")
}

fn view_box(shapes: &[Shape]) -> String {
    let corners: Vec<Point> = shapes
        .iter()
        .flat_map(|shape| match shape {
            Shape::Rect(b) | Shape::Ellipse(b) | Shape::Diamond(b) => vec![Point { x: b.x, y: b.y }, Point { x: b.x + b.w, y: b.y + b.h }],
            Shape::Html(h) => vec![Point { x: h.x, y: h.y }, Point { x: h.x + h.w, y: h.y + h.h }],
            Shape::Mermaid(m) => vec![Point { x: m.x, y: m.y }, Point { x: m.x + m.w, y: m.y + m.h }],
            Shape::File(f) => vec![Point { x: f.x, y: f.y }, Point { x: f.x + f.w, y: f.y + f.h }],
            Shape::Text(t) => vec![Point { x: t.x, y: t.y }],
            Shape::Arrow(l) | Shape::Line(l) => [&l.from, &l.to]
                .into_iter()
                .filter_map(|a| match a {
                    Anchor::Point(p) => Some(*p),
                    Anchor::Shape(_) => None,
                })
                .chain(l.points.iter().copied())
                .collect(),
            Shape::Path(p) => p.points.clone(),
            Shape::Unknown => Vec::new(),
        })
        .collect();
    if corners.is_empty() {
        return "0 0 800 600".into();
    }
    let fold = |pick: fn(&Point) -> f64, f: fn(f64, f64) -> f64, start: f64| corners.iter().map(pick).fold(start, f);
    let (left, top) = (fold(|p| p.x, f64::min, f64::INFINITY), fold(|p| p.y, f64::min, f64::INFINITY));
    let (right, bottom) = (fold(|p| p.x, f64::max, f64::NEG_INFINITY), fold(|p| p.y, f64::max, f64::NEG_INFINITY));
    format!("{} {} {} {}", left - PADDING, top - PADDING, right - left + 2.0 * PADDING, bottom - top + 2.0 * PADDING)
}
