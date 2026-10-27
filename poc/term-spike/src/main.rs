use dioxus::prelude::*;
use dxterm::{TerminalView, use_terminal_writer};
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::JsFuture;

fn main() {
    dioxus::launch(App);
}

async fn stream_bytes() -> Vec<u8> {
    let window = web_sys::window().unwrap();
    let response: web_sys::Response = JsFuture::from(window.fetch_with_str("/stream.bin")).await.unwrap().dyn_into().unwrap();
    let buffer = JsFuture::from(response.array_buffer().unwrap()).await.unwrap();
    js_sys::Uint8Array::new(&buffer).to_vec()
}

fn now() -> f64 {
    web_sys::window().unwrap().performance().unwrap().now()
}

#[component]
fn App() -> Element {
    let writer = use_terminal_writer();
    let mut drained = use_signal(|| None::<(usize, f64)>);
    let mut selected = use_signal(String::new);
    let mut size = use_signal(|| (0u16, 0u16));

    use_future(move || async move {
        let bytes = stream_bytes().await;
        let start = now();
        for chunk in bytes.chunks(256 * 1024) {
            writer.write(chunk.to_vec()).await;
        }
        drained.set(Some((bytes.len(), now() - start)));
    });

    rsx! {
        div { id: "term", style: "width: 960px; height: 640px;",
            TerminalView {
                writer,
                on_input: move |_bytes: Vec<u8>| {},
                on_resize: move |cols_rows| size.set(cols_rows),
                on_link: move |_link| {},
                on_selection: move |text| selected.set(text),
            }
        }
        p { id: "drained",
            if let Some((bytes, ms)) = drained() { "{bytes} {ms}" }
        }
        p { id: "selected", "{selected}" }
        p { id: "size", "{size().0}x{size().1}" }
    }
}
