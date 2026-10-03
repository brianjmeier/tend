
include!(concat!(env!("OUT_DIR"), "/trusted-mobile-app.rs"));

pub fn asset_in(path: &str, files: &[(&str, &'static [u8])]) -> Option<&'static [u8]> {
    let path = if path == "/" { "/index.html" } else { path };
    if path.bytes().any(|byte| byte == b'%' || byte == b'\\' || byte.is_ascii_control()) || path.contains("//") || path.split('/').any(|part| part == "." || part == "..") { return None; }
    files.iter().find(|(name, _)| *name == path).map(|(_, bytes)| *bytes)
}

pub fn content_type(path: &str) -> &'static str {
    if path == "/" || path.ends_with(".html") { "text/html; charset=utf-8" }
    else if path.ends_with(".js") || path.ends_with(".mjs") { "text/javascript; charset=utf-8" }
    else if path.ends_with(".css") { "text/css; charset=utf-8" }
    else if path.ends_with(".json") || path.ends_with(".map") { "application/json; charset=utf-8" }
    else if path.ends_with(".webmanifest") { "application/manifest+json; charset=utf-8" }
    else if path.ends_with(".svg") { "image/svg+xml" }
    else if path.ends_with(".png") { "image/png" }
    else if path.ends_with(".ico") { "image/x-icon" }
    else if path.ends_with(".woff2") { "font/woff2" }
    else if path.ends_with(".woff") { "font/woff" }
    else { "application/octet-stream" }
}
