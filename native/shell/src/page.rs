use tauri::Url;

pub const MAIN: &str = "main";

pub const PAGE: &str = "index.html";

const FRAMED_PAGE: &str = "about:srcdoc";

pub const FRAMES_SCRIPT: &str = include_str!("frames.js");

pub fn own_page(url: &Url) -> bool {
    let tauri_host = url.scheme() == "tauri" && url.host_str() == Some("localhost");
    let android_host = cfg!(target_os = "android") && matches!(url.scheme(), "http" | "https") && url.host_str() == Some("tauri.localhost");
    tauri_host || android_host || url.as_str() == FRAMED_PAGE
}

#[cfg(test)]
#[allow(clippy::expect_used, reason = "test fixtures are literal URLs")]
mod tests {
    use tauri::Url;

    use super::own_page;

    #[test]
    fn own_page_allows_only_the_apps_origin_and_framed_pages() {
        let parse = |raw: &str| Url::parse(raw).expect("valid test url");
        assert!(own_page(&parse("tauri://localhost/index.html")));
        assert!(own_page(&parse("about:srcdoc")));
        assert!(!own_page(&parse("https://example.com/")));
        assert!(!own_page(&parse("http://127.0.0.1:8787/")));
        assert_eq!(own_page(&parse("http://tauri.localhost/index.html")), cfg!(target_os = "android"));
        assert_eq!(own_page(&parse("https://tauri.localhost/index.html")), cfg!(target_os = "android"));
    }
}
