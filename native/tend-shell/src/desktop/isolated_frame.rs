use std::borrow::Cow;
use std::collections::BTreeSet;

use tauri::http::{header, HeaderValue, Request, Response};

pub(crate) const ISOLATED_VIEW_PATH: &str = "/isolated-view.html";
pub(crate) const ISOLATED_FRAME_FILES_PATH: &str = "/isolated-frame-files.json";

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct IsolatedFrameFiles(BTreeSet<String>);

impl IsolatedFrameFiles {
    pub(crate) fn listed(list: Option<&[u8]>) -> Self {
        let files: Vec<String> = list.and_then(|bytes| serde_json::from_slice(bytes).ok()).unwrap_or_else(|| {
            eprintln!("[tend shell] the bundle names no isolated frame files ({ISOLATED_FRAME_FILES_PATH}); a peer's view cannot load");
            Vec::new()
        });
        Self(files.into_iter().filter(|path| path.starts_with('/')).collect())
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

#[cfg(test)]
mod tests {
    use super::*;

    const LIST: &str = r#"["/assets/design-c.css", "/assets/dist-b.js", "/assets/isolatedView-a.js", "/assets/lazy-d.js", "/assets/paper-e.png", "/fonts/hand.woff2", "/isolated-view.html"]"#;

    fn files() -> IsolatedFrameFiles {
        IsolatedFrameFiles::listed(Some(LIST.as_bytes()))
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
    fn a_bundle_without_the_build_s_list_opens_nothing_to_the_frame() {
        for list in [None, Some(&b"not json"[..])] {
            let files = IsolatedFrameFiles::listed(list);
            assert!(!files.serves(ISOLATED_VIEW_PATH));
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
