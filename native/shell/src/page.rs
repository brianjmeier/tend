use tauri::Url;

pub const MAIN: &str = "main";

pub const PAGE: &str = "index.html";

const FRAMED_PAGE: &str = "about:srcdoc";

pub const FRAMES_SCRIPT: &str = include_str!("frames.js");

pub fn own_page(url: &Url) -> bool {
    (url.scheme() == "tauri" && url.host_str() == Some("localhost")) || url.as_str() == FRAMED_PAGE
}
