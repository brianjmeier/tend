pub const REQUEST_BODY_BOUND: usize = 64 * 1024;
pub const MACHINE_UPLOAD_CHUNK_BYTES: usize = 8 * 1024 * 1024;
const fn base64_len(bytes: usize) -> usize {
    bytes.div_ceil(3) * 4
}
pub const MACHINE_UPLOAD_REQUEST_BODY_BOUND: usize = base64_len(MACHINE_UPLOAD_CHUNK_BYTES) + REQUEST_BODY_BOUND;
const CONVERSATION_DRAFT_MAX_BYTES: usize = 16 * 1024;
const JSON_STRING_MAX_EXPANSION: usize = 6;
pub const CONVERSATION_DRAFT_REQUEST_BODY_BOUND: usize = REQUEST_BODY_BOUND + CONVERSATION_DRAFT_MAX_BYTES * JSON_STRING_MAX_EXPANSION;
pub const REQUEST_FRAME_BOUND: usize = base64_len(MACHINE_UPLOAD_REQUEST_BODY_BOUND) + REQUEST_BODY_BOUND + 1;
const PAGE_CAPTURE_MAX_BYTES: usize = 768 * 1024;
pub const PAGE_CAPTURE_REQUEST_BODY_BOUND: usize = base64_len(PAGE_CAPTURE_MAX_BYTES) + REQUEST_BODY_BOUND;

pub fn request_body_bound(method: &str, path: &str) -> usize {
    if method == "POST" && path == "/v1/rpc/machines.upload.append" {
        MACHINE_UPLOAD_REQUEST_BODY_BOUND
    } else if method == "POST" && path == "/v1/rpc/sessions.draft" {
        CONVERSATION_DRAFT_REQUEST_BODY_BOUND
    } else if method == "POST" && path == "/v1/rpc/boards.capture.answer" {
        PAGE_CAPTURE_REQUEST_BODY_BOUND
    } else {
        REQUEST_BODY_BOUND
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_upload_posts_receive_the_file_bound() {
        assert_eq!(request_body_bound("POST", "/v1/rpc/machines.upload.append"), MACHINE_UPLOAD_REQUEST_BODY_BOUND);
        assert_eq!(request_body_bound("POST", "/v1/rpc/tools"), REQUEST_BODY_BOUND);
        assert_eq!(request_body_bound("POST", "/v1/rpc/sessions.draft"), CONVERSATION_DRAFT_REQUEST_BODY_BOUND);
        assert_eq!(request_body_bound("POST", "/v1/rpc/boards.capture.answer"), PAGE_CAPTURE_REQUEST_BODY_BOUND);
        assert_eq!(request_body_bound("GET", "/v1/rpc/sessions.draft"), REQUEST_BODY_BOUND);
        assert_eq!(request_body_bound("POST", "/v1/rpc/sessions.draft?other"), REQUEST_BODY_BOUND);
        assert_eq!(request_body_bound("GET", "/v1/rpc/machines.upload.append"), REQUEST_BODY_BOUND);
        assert_eq!(request_body_bound("POST", "/v1/rpc/machines.upload.append?other"), REQUEST_BODY_BOUND);
    }
}
