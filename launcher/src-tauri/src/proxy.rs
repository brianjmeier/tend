//! The local door: an HTTP/1.1 server on 127.0.0.1 that answers the webview
//! from the sealed line. The page the daemon serves — and every fetch it
//! makes — arrives here in the clear on the loopback and leaves sealed;
//! `http://127.0.0.1:<port>/` is a secure context to the webview, so the
//! phone's P-256 device key works exactly as it does behind https.
//!
//! Hop-by-hop headers stay here; `Host` and `Origin` ride through, so the
//! daemon's own origin check sees the webview's true origin and the phone
//! is told apart from a script. Bodies are bounded by the daemon (64 KiB);
//! answers stream chunk by chunk as the home sends them.

use std::net::SocketAddr;
use std::sync::Arc;

use bytes::Bytes;
use http_body_util::{combinators::BoxBody, BodyExt, Full, StreamBody};
use hyper::body::{Frame, Incoming};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use tokio::net::TcpListener;
use tokio::sync::watch;

use crate::line::{LineError, LineKeeper};

const HOP_HEADERS: &[&str] = &["connection", "keep-alive", "transfer-encoding", "upgrade", "content-length", "proxy-connection"];

pub struct LocalDoor {
    pub address: SocketAddr,
    stop: watch::Sender<bool>,
    serving: tokio::task::JoinHandle<()>,
}

impl LocalDoor {
    pub fn url(&self) -> String {
        format!("http://{}/", self.address)
    }

    pub fn close(&self) {
        let _ = self.stop.send(true);
        self.serving.abort();
    }
}

impl Drop for LocalDoor {
    fn drop(&mut self) {
        self.serving.abort();
    }
}

/// Open the door on an ephemeral loopback port, answering from the
/// keeper's line — redialed behind the same door whenever it is found dead.
pub async fn open(keeper: Arc<LineKeeper>) -> std::io::Result<LocalDoor> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let address = listener.local_addr()?;
    let (stop, mut stopped) = watch::channel(false);
    let serving = tokio::spawn(async move {
        loop {
            let accepted = tokio::select! {
                accepted = listener.accept() => accepted,
                _ = stopped.changed() => break,
            };
            let Ok((stream, _)) = accepted else { continue };
            let keeper = keeper.clone();
            tokio::spawn(async move {
                let io = TokioIo::new(stream);
                let service = service_fn(move |request| answer(keeper.clone(), request));
                let _ = http1::Builder::new()
                    .keep_alive(true)
                    .serve_connection(io, service)
                    .await;
            });
        }
    });
    Ok(LocalDoor { address, stop, serving })
}

type Body = BoxBody<Bytes, std::io::Error>;

fn plain(status: StatusCode, text: &str) -> Response<Body> {
    Response::builder()
        .status(status)
        .header("content-type", "text/plain; charset=utf-8")
        .header("cache-control", "no-store")
        .body(Full::new(Bytes::from(text.to_string())).map_err(|never| match never {}).boxed())
        .expect("a plain answer")
}

async fn answer(keeper: Arc<LineKeeper>, request: Request<Incoming>) -> Result<Response<Body>, hyper::Error> {
    let method = request.method().as_str().to_string();
    let path = request
        .uri()
        .path_and_query()
        .map(|pq| pq.as_str().to_string())
        .unwrap_or_else(|| "/".to_string());
    let headers: Vec<(String, String)> = request
        .headers()
        .iter()
        .filter(|(name, _)| !HOP_HEADERS.contains(&name.as_str()))
        .filter_map(|(name, value)| value.to_str().ok().map(|v| (name.as_str().to_string(), v.to_string())))
        .collect();
    let body = match request.into_body().collect().await {
        Ok(collected) => collected.to_bytes(),
        Err(error) => return Ok(plain(StatusCode::BAD_REQUEST, &format!("The request body could not be read: {error}."))),
    };
    let body = if body.is_empty() && (method == "GET" || method == "HEAD") { None } else { Some(&body[..]) };

    let line = match keeper.line().await {
        Ok(line) => line,
        Err(LineError::Closed { code, reason }) => {
            return Ok(plain(StatusCode::BAD_GATEWAY, &format!("Tend at home is not on the line ({code} {reason}).")));
        }
        Err(error) => return Ok(plain(StatusCode::BAD_GATEWAY, &error.to_string())),
    };
    let answered = match line.request(&method, &path, &headers, body).await {
        Ok(answered) => answered,
        Err(LineError::Closed { code, reason }) => {
            return Ok(plain(StatusCode::BAD_GATEWAY, &format!("Tend at home is not on the line ({code} {reason}).")));
        }
        Err(error) => return Ok(plain(StatusCode::BAD_GATEWAY, &error.to_string())),
    };
    let mut response = Response::builder().status(answered.status);
    for (name, value) in &answered.headers {
        if HOP_HEADERS.contains(&name.as_str()) {
            continue;
        }
        response = response.header(name, value);
    }
    let stream = tokio_stream_of(answered.body);
    let body = StreamBody::new(stream).boxed();
    Ok(response.body(body).unwrap_or_else(|_| plain(StatusCode::BAD_GATEWAY, "The answer's head could not be built.")))
}

/// The line's body channel as a hyper body: each chunk a data frame, an
/// abort an error, the channel's end the body's end.
fn tokio_stream_of(
    mut receiver: tokio::sync::mpsc::Receiver<Result<Bytes, LineError>>,
) -> impl futures_util::Stream<Item = Result<Frame<Bytes>, std::io::Error>> {
    futures_util::stream::poll_fn(move |cx| {
        receiver.poll_recv(cx).map(|next| match next {
            Some(Ok(bytes)) => Some(Ok(Frame::data(bytes))),
            Some(Err(error)) => Some(Err(std::io::Error::other(error.to_string()))),
            None => None,
        })
    })
}
