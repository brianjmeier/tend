use merman::{OperationControl, RenderOutput, RenderRequest, Renderer, SvgRequest};

pub fn svg_of(source: &str) -> Result<String, String> {
    let output = Renderer::new()
        .render(RenderRequest::svg(source, OperationControl::new(), SvgRequest::default()))
        .map_err(|e| e.to_string())?;
    match output {
        RenderOutput::Svg(Some(svg)) => Ok(svg.svg().to_string()),
        _ => Err("no Mermaid diagram in source".into()),
    }
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn mermaid_svg(source: &str) -> Result<String, wasm_bindgen::JsError> {
    svg_of(source).map_err(|e| wasm_bindgen::JsError::new(&e))
}

#[cfg(test)]
mod tests {
    use super::svg_of;

    fn assert_svg_names(source: &str, labels: &[&str]) {
        let svg = svg_of(source).unwrap();
        assert!(svg.starts_with("<svg"), "{}", &svg[..svg.len().min(80)]);
        for label in labels {
            assert!(svg.contains(label), "missing {label}");
        }
    }

    #[test]
    fn flowchart() {
        assert_svg_names("flowchart LR\n  ask[Ask] --> build[Build] --> review{Review}\n  review -->|ok| land[Land]", &["Ask", "Build", "Review", "Land"]);
    }

    #[test]
    fn sequence() {
        assert_svg_names("sequenceDiagram\n  Tendy->>Sprout: start\n  Sprout-->>Tendy: done", &["Tendy", "Sprout", "start"]);
    }

    #[test]
    fn state() {
        assert_svg_names("stateDiagram-v2\n  [*] --> Waiting\n  Waiting --> Working\n  Working --> [*]", &["Waiting", "Working"]);
    }

    #[test]
    fn class() {
        assert_svg_names("classDiagram\n  class Station {\n    +press()\n  }\n  Station <|-- Pantry", &["Station", "Pantry"]);
    }

    #[test]
    fn gantt() {
        assert_svg_names("gantt\n  dateFormat YYYY-MM-DD\n  section Rewrite\n  Spikes :a1, 2026-10-27, 2d\n  Contract :after a1, 5d", &["Spikes", "Contract"]);
    }

    #[test]
    fn rejects_text_that_is_not_mermaid() {
        assert!(svg_of("just words").is_err());
    }
}
