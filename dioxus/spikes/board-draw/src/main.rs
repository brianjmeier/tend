use dioxus::prelude::*;
use std::time::Duration;

const SHAPES: usize = 2_000;
const PATCHED_PER_TICK: usize = 20;

#[derive(Clone, PartialEq)]
struct Shape {
    x: f64,
    y: f64,
    text: String,
}

fn initial_shapes() -> Vec<Shape> {
    (0..SHAPES)
        .map(|i| Shape {
            x: (i % 50) as f64 * 180.0,
            y: (i / 50) as f64 * 110.0,
            text: format!("card {i}"),
        })
        .collect()
}

const PROBE: &str = r#"
const camera = document.getElementById('camera');
const measure = (ms) => new Promise((resolve) => {
  const gaps = [];
  let last = performance.now();
  const start = last;
  const tick = (now) => {
    gaps.push(now - last);
    last = now;
    const t = (now - start) / 1000;
    camera.style.transform = `translate(${-Math.sin(t) * 2000}px, ${-Math.cos(t) * 800}px) scale(0.5)`;
    if (now - start < ms) requestAnimationFrame(tick); else resolve(gaps.slice(1));
  };
  requestAnimationFrame(tick);
});
const stats = (gaps) => {
  const s = [...gaps].sort((a, b) => a - b);
  return { frames: s.length, p50: s[Math.floor(s.length * 0.5)], p95: s[Math.floor(s.length * 0.95)], max: s[s.length - 1] };
};
await measure(1000);
const cam = stats(await measure(3000));
dioxus.send('stream');
const stream = stats(await measure(3000));
dioxus.send({ visibility: document.visibilityState, cam, stream });
"#;

fn main() {
    dioxus::launch(App);
}

#[cfg(target_os = "macos")]
fn keep_rendering_while_occluded() {
    use dioxus::desktop::wry::WebViewExtMacOS;
    let webview = dioxus::desktop::window().webview.webview();
    unsafe {
        let _: () = objc2::msg_send![&*webview, _setWindowOcclusionDetectionEnabled: false];
    }
}

#[component]
fn App() -> Element {
    let mut shapes = use_signal(initial_shapes);
    let mut streaming = use_signal(|| false);

    #[cfg(target_os = "macos")]
    use_hook(keep_rendering_while_occluded);

    use_future(move || async move {
        let mut probe = document::eval(PROBE);
        let _ = probe.recv::<String>().await;
        streaming.set(true);
        let result = probe.recv::<serde_json::Value>().await.unwrap();
        println!("BOARD-DRAW {result}");
        #[cfg(not(target_arch = "wasm32"))]
        std::process::exit(0);
    });

    use_future(move || async move {
        let mut serial = 0usize;
        loop {
            futures_timer::Delay::new(Duration::from_millis(150)).await;
            if !streaming() {
                continue;
            }
            serial += 1;
            let mut all = shapes.write();
            for k in 0..PATCHED_PER_TICK {
                let i = (serial * 97 + k * 131) % SHAPES;
                all[i].text = format!("card {i} · revision {serial}");
                all[i].x += 3.0;
            }
        }
    });

    rsx! {
        div { style: "position: fixed; inset: 0; overflow: hidden; background: #f7f5f0; font: 13px system-ui;",
            div { id: "camera", style: "transform-origin: 0 0; will-change: transform;",
                svg { width: "9000", height: "4400",
                    for (i, shape) in shapes.read().iter().enumerate() {
                        g { key: "{i}", transform: "translate({shape.x} {shape.y})",
                            rect { width: "160", height: "90", rx: "8", fill: "#fff", stroke: "#c9c3b8" }
                            text { x: "12", y: "28", "{shape.text}" }
                        }
                    }
                }
            }
        }
    }
}
