use std::borrow::Cow;
use std::collections::BTreeSet;

use tauri::http::{header, HeaderValue, Request, Response};

pub(crate) const ISOLATED_VIEW_PATH: &str = "/isolated-view.html";

const ASSETS: &str = "/assets/";

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct IsolatedFrameFiles(BTreeSet<String>);

impl IsolatedFrameFiles {
    pub(crate) fn read(read: impl Fn(&str) -> Option<Vec<u8>>) -> Self {
        let mut files = BTreeSet::new();
        let mut waiting = vec![ISOLATED_VIEW_PATH.to_owned()];
        while let Some(path) = waiting.pop() {
            if files.contains(&path) {
                continue;
            }
            if ![".html", ".css", ".js"].iter().any(|kind| path.ends_with(kind)) {
                files.insert(path);
                continue;
            }
            let Some(bytes) = read(&path) else { continue };
            let text = String::from_utf8_lossy(&bytes);
            waiting.extend(references_of(&path, &text));
            files.insert(path);
        }
        Self(files)
    }

    pub(crate) fn serves(&self, path: &str) -> bool {
        self.0.contains(path)
    }

    pub(crate) fn open(&self, request: &Request<Vec<u8>>, response: &mut Response<Cow<'static, [u8]>>) {
        let path = request.uri().path();
        if !self.serves(path) {
            return;
        }
        response.headers_mut().insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
        if path != ISOLATED_VIEW_PATH {
            return;
        }
        let (Some(scheme), Some(host)) = (request.uri().scheme_str(), request.uri().host()) else { return };
        let origin = format!("{scheme}://{host}");
        let Some(policy) = response.headers().get(header::CONTENT_SECURITY_POLICY).and_then(|value| value.to_str().ok()) else { return };
        if let Ok(named) = HeaderValue::from_str(&self_named(policy, &origin)) {
            response.headers_mut().insert(header::CONTENT_SECURITY_POLICY, named);
        }
    }
}

fn self_named(policy: &str, origin: &str) -> String {
    policy.replace("'self'", &format!("'self' {origin}"))
}

fn quoted_after<'a>(text: &'a str, marker: &str) -> Vec<&'a str> {
    text.match_indices(marker)
        .filter_map(|(at, _)| {
            let rest = &text[at + marker.len()..];
            rest.find('"').map(|end| &rest[..end])
        })
        .collect()
}

fn references_of(path: &str, text: &str) -> Vec<String> {
    if path.ends_with(".html") {
        return ["src=\"", "href=\""]
            .iter()
            .flat_map(|marker| quoted_after(text, marker))
            .filter(|reference| reference.starts_with(ASSETS))
            .map(str::to_owned)
            .collect();
    }
    if path.ends_with(".css") {
        return text
            .match_indices("url(")
            .filter_map(|(at, _)| {
                let rest = &text[at + 4..];
                rest.find(')').map(|end| rest[..end].trim_matches(|c| c == '"' || c == '\''))
            })
            .filter(|reference| reference.starts_with('/') && !reference.starts_with("//"))
            .map(str::to_owned)
            .collect();
    }
    if path.ends_with(".js") {
        return ["\"./", "'./", "`./"]
            .iter()
            .flat_map(|marker| {
                let close = &marker[..1];
                text.match_indices(marker).filter_map(move |(at, _)| {
                    let rest = &text[at + marker.len()..];
                    rest.find(close).map(|end| &rest[..end])
                })
            })
            .filter(|name| (name.ends_with(".js") || name.ends_with(".css")) && !name.contains('/'))
            .map(|name| format!("{ASSETS}{name}"))
            .collect();
    }
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn bundle() -> HashMap<&'static str, &'static str> {
        HashMap::from([
            (ISOLATED_VIEW_PATH, r#"<script type="module" crossorigin src="/assets/isolatedView-a.js"></script><link rel="modulepreload" crossorigin href="/assets/dist-b.js"><link rel="stylesheet" crossorigin href="/assets/design-c.css"><link rel="icon" href="/favicon.svg">"#),
            ("/assets/isolatedView-a.js", r#"import{a}from"./dist-b.js";const lazy=()=>import("./lazy-d.js");"#),
            ("/assets/dist-b.js", r#"export const a=1"#),
            ("/assets/lazy-d.js", r#"export default 2"#),
            ("/assets/design-c.css", r#"@font-face{src:url(/fonts/hand.woff2)}body{background:url("/assets/paper-e.png")}"#),
            ("/fonts/hand.woff2", "font"),
            ("/assets/paper-e.png", "png"),
            ("/assets/app-main.js", r#"import{a}from"./dist-b.js""#),
            ("/index.html", r#"<script src="/assets/app-main.js"></script>"#),
        ])
    }

    fn files() -> IsolatedFrameFiles {
        let bundle = bundle();
        IsolatedFrameFiles::read(|path| bundle.get(path).map(|text| text.as_bytes().to_vec()))
    }

    fn served(path: &str, policy: Option<&str>) -> Response<Cow<'static, [u8]>> {
        let request = Request::builder().uri(format!("tauri://localhost{path}")).body(Vec::new()).unwrap();
        let mut response = Response::builder().header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "tauri://localhost");
        if let Some(policy) = policy {
            response = response.header(header::CONTENT_SECURITY_POLICY, policy);
        }
        let mut response = response.body(Cow::Borrowed(&b""[..])).unwrap();
        files().open(&request, &mut response);
        response
    }

    #[test]
    fn the_frame_page_and_every_file_it_loads_are_open_to_the_opaque_frame() {
        for path in [ISOLATED_VIEW_PATH, "/assets/isolatedView-a.js", "/assets/dist-b.js", "/assets/lazy-d.js", "/assets/design-c.css", "/fonts/hand.woff2", "/assets/paper-e.png"] {
            assert!(files().serves(path), "{path}");
            assert_eq!(served(path, None).headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], "*", "{path}");
        }
    }

    #[test]
    fn the_main_window_s_own_files_keep_the_app_origin() {
        for path in ["/index.html", "/assets/app-main.js", "/favicon.svg", "/v1/views/workers/abc"] {
            assert!(!files().serves(path), "{path}");
            assert_eq!(served(path, None).headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], "tauri://localhost", "{path}");
        }
    }

    #[test]
    fn the_frame_page_s_policy_names_the_app_origin_beside_self_so_an_opaque_frame_still_loads_its_scripts() {
        let response = served(ISOLATED_VIEW_PATH, Some("default-src 'self'; script-src 'self' blob: 'sha256-x'; font-src 'self' data:"));
        assert_eq!(
            response.headers()[header::CONTENT_SECURITY_POLICY],
            "default-src 'self' tauri://localhost; script-src 'self' tauri://localhost blob: 'sha256-x'; font-src 'self' tauri://localhost data:"
        );
        let other = served("/assets/dist-b.js", Some("script-src 'self'"));
        assert_eq!(other.headers()[header::CONTENT_SECURITY_POLICY], "script-src 'self'");
    }
}
