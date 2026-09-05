//! Shared desktop/mobile request bounds; TypeScript's request-limits.ts
//! carries the same limits for daemon and relay.
pub const REQUEST_BODY_BOUND: usize = 64 * 1024;
pub const MACHINE_UPLOAD_REQUEST_BODY_BOUND: usize = 16 * 1024 * 1024;
pub const REQUEST_FRAME_BOUND: usize = MACHINE_UPLOAD_REQUEST_BODY_BOUND.div_ceil(3) * 4 + REQUEST_BODY_BOUND + 1;

pub fn request_body_bound(method: &str, path: &str) -> usize {
    if method == "POST" && path == "/v1/rpc/machines.upload" {
        MACHINE_UPLOAD_REQUEST_BODY_BOUND
    } else {
        REQUEST_BODY_BOUND
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_upload_posts_receive_the_file_bound() {
        assert_eq!(request_body_bound("POST", "/v1/rpc/machines.upload"), MACHINE_UPLOAD_REQUEST_BODY_BOUND);
        assert_eq!(request_body_bound("POST", "/v1/rpc/tools"), REQUEST_BODY_BOUND);
        assert_eq!(request_body_bound("GET", "/v1/rpc/machines.upload"), REQUEST_BODY_BOUND);
        assert_eq!(request_body_bound("POST", "/v1/rpc/machines.upload?other"), REQUEST_BODY_BOUND);
    }
}
