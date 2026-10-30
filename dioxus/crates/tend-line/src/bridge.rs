//! The line on a Unix socket: each HTTP request the app's client sends there rides the line, and its
//! answer streams back, so the phone's app reaches its home the way the Mac's reaches its daemon.

use std::convert::Infallible;
use std::path::Path;
use std::sync::Arc;

use http_body_util::combinators::UnsyncBoxBody;
use http_body_util::{BodyExt, Full, StreamBody};
use hyper::body::{Frame, Incoming};
use hyper::{Response, StatusCode};
use hyper_util::rt::TokioIo;
use tend_world::Bytes;
use tokio::net::UnixListener;
use tokio::task::JoinHandle;

use crate::{Line, LineFault, Request};

type Answered = Response<UnsyncBoxBody<Bytes, LineFault>>;

/// Serves the line while it lives; dropped, it stops taking connections.
pub struct Bridge {
    task: JoinHandle<()>,
}

impl Drop for Bridge {
    fn drop(&mut self) {
        self.task.abort();
    }
}

/// Headers that belong to one hop, never carried across the line.
const HOP: &[&str] = &["connection", "host", "keep-alive", "transfer-encoding", "upgrade", "content-length"];

fn words(status: StatusCode, fault: &LineFault) -> Answered {
    let mut answer = Response::new(Full::new(Bytes::from(fault.to_string())).map_err(|never: Infallible| match never {}).boxed_unsync());
    *answer.status_mut() = status;
    answer
}

async fn answer(line: Arc<Line>, request: hyper::Request<Incoming>) -> Result<Answered, Infallible> {
    let (head, body) = request.into_parts();
    let body = match body.collect().await {
        Ok(collected) => collected.to_bytes(),
        Err(error) => return Ok(words(StatusCode::BAD_REQUEST, &LineFault::Dial(error.to_string()))),
    };
    let headers = head
        .headers
        .iter()
        .filter(|(name, _)| !HOP.contains(&name.as_str()))
        .filter_map(|(name, value)| Some((name.as_str().to_owned(), value.to_str().ok()?.to_owned())))
        .collect();
    let path = head.uri.path_and_query().map_or("/", |path| path.as_str()).to_owned();
    let request = Request { method: head.method.as_str().to_owned(), path, headers, body: (!body.is_empty()).then_some(body) };
    let answered = match line.request(request).await {
        Ok(answered) => answered,
        Err(timeout @ LineFault::Timeout { .. }) => return Ok(words(StatusCode::GATEWAY_TIMEOUT, &timeout)),
        Err(fault) => return Ok(words(StatusCode::BAD_GATEWAY, &fault)),
    };
    let chunks = futures::stream::unfold(answered.body, |mut body| async move { Some((body.next().await?.map(Frame::data), body)) });
    let mut response = Response::new(StreamBody::new(chunks).boxed_unsync());
    *response.status_mut() = StatusCode::from_u16(answered.status).unwrap_or(StatusCode::BAD_GATEWAY);
    for (name, value) in answered.headers.iter().filter(|(name, _)| !HOP.contains(&name.as_str())) {
        if let (Ok(name), Ok(value)) = (hyper::header::HeaderName::try_from(name.as_str()), hyper::header::HeaderValue::try_from(value.as_str())) {
            response.headers_mut().append(name, value);
        }
    }
    Ok(response)
}

/// Serves `line` at `at`, replacing a socket left there; any other file at `at` is not.
///
/// # Errors
/// When nothing can listen at `at`.
pub fn bridge(line: Arc<Line>, at: &Path) -> std::io::Result<Bridge> {
    use std::os::unix::fs::FileTypeExt;
    if std::fs::symlink_metadata(at).is_ok_and(|meta| meta.file_type().is_socket()) {
        std::fs::remove_file(at)?;
    }
    let listener = UnixListener::bind(at)?;
    let task = tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            let line = line.clone();
            tokio::spawn(async move {
                let service = hyper::service::service_fn(move |request| answer(line.clone(), request));
                // A client that hangs up mid-answer ends only its own connection.
                let _ = hyper::server::conn::http1::Builder::new().serve_connection(TokioIo::new(stream), service).await;
            });
        }
    });
    Ok(Bridge { task })
}
