use tauri::Url;

pub const MAIN: &str = "main";

pub const PAGE: &str = "index.html";

pub fn own_page(url: &Url) -> bool {
    url.scheme() == "tauri" && url.host_str() == Some("localhost")
}
