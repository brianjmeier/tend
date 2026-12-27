use std::{future::Future, path::PathBuf, sync::Mutex};

use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper::{
    Method, Request,
    client::conn::http1::{self, Connection, SendRequest},
};
use hyper_util::rt::TokioIo;
use serde::{Deserialize, Serialize};
use tokio::net::UnixStream;

pub const LINE_BOUND: usize = 64 * 1024 * 1024;

const NAME_BOUND: usize = 128;

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Door {
    pub socket: PathBuf,
    pub credential: PathBuf,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Called {
    Answered { status: u16, body: String },
    Unreachable,
    Refused { why: String },
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Route {
    Data,
    Live { ask: String },
    Terminal { ask: String },
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Ended {
    Closed,
    Stopped,
    Unreachable,
    Unstarted { why: String },
    Refused { status: u16, body: String },
    TooLong { bound: usize },
}

pub fn plain_name(name: &str) -> bool {
    name.len() <= NAME_BOUND
        && name
            .split('.')
            .all(|word| !word.is_empty() && word.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-'))
}

pub fn name_refusal(name: &str) -> String {
    format!("{name:?} is not the name of a procedure: words of letters, digits, - and _, joined by single dots, so nothing was sent to the daemon")
}

type Opened = (SendRequest<Full<Bytes>>, Connection<TokioIo<UnixStream>, Full<Bytes>>, String);

async fn opened(door: &Door) -> Option<Opened> {
    let credential = tokio::fs::read_to_string(&door.credential).await.ok()?;
    let credential = credential.trim().to_owned();
    if credential.is_empty() {
        return None;
    }
    let stream = UnixStream::connect(&door.socket).await.ok()?;
    let (sender, connection) = http1::handshake(TokioIo::new(stream)).await.ok()?;
    Some((sender, connection, credential))
}

fn request(method: Method, path: &str, credential: &str, body: Option<String>) -> Option<Request<Full<Bytes>>> {
    let builder = Request::builder()
        .method(method)
        .uri(path)
        .header("host", "tend.local")
        .header("authorization", format!("Bearer {credential}"));
    match body {
        Some(body) => builder.header("content-type", "application/json").body(Full::new(Bytes::from(body))).ok(),
        None => builder.body(Full::new(Bytes::new())).ok(),
    }
}

async fn answered(sender: &mut SendRequest<Full<Bytes>>, request: Request<Full<Bytes>>) -> Option<(u16, String)> {
    let response = sender.send_request(request).await.ok()?;
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.ok()?.to_bytes();
    Some((status, String::from_utf8_lossy(&bytes).into_owned()))
}

const MAX_IDLE: usize = 4;

struct Pooled {
    sender: SendRequest<Full<Bytes>>,
    credential: String,
}

pub struct Pool {
    door: Door,
    idle: Mutex<Vec<Pooled>>,
}

impl Pool {
    pub fn new(door: Door) -> Pool {
        Pool { door, idle: Mutex::default() }
    }

    pub fn door(&self) -> &Door {
        &self.door
    }

    fn take(&self) -> Option<Pooled> {
        let mut idle = self.idle.lock().ok()?;
        while let Some(pooled) = idle.pop() {
            if !pooled.sender.is_closed() {
                return Some(pooled);
            }
        }
        None
    }

    fn put(&self, pooled: Pooled) {
        if pooled.sender.is_closed() {
            return;
        }
        if let Ok(mut idle) = self.idle.lock()
            && idle.len() < MAX_IDLE
        {
            idle.push(pooled);
        }
    }

    fn clear(&self) {
        if let Ok(mut idle) = self.idle.lock() {
            idle.clear();
        }
    }

    async fn open(&self) -> Option<Pooled> {
        let (sender, connection, credential) = opened(&self.door).await?;
        drop(tokio::spawn(async move {
            drop(connection.await);
        }));
        Some(Pooled { sender, credential })
    }

    pub async fn call(&self, name: &str, body: String) -> Called {
        if !plain_name(name) {
            return Called::Refused { why: name_refusal(name) };
        }
        let path = format!("/v1/rpc/{name}");
        if let Some(mut pooled) = self.take()
            && pooled.sender.ready().await.is_ok()
            && let Some(req) = request(Method::POST, &path, &pooled.credential, Some(body.clone()))
            && let Some((status, answer)) = answered(&mut pooled.sender, req).await
        {
            if status != 401 {
                self.put(pooled);
                return Called::Answered { status, body: answer };
            }
            self.clear();
        }
        let Some(mut pooled) = self.open().await else {
            return Called::Unreachable;
        };
        if pooled.sender.ready().await.is_err() {
            return Called::Unreachable;
        }
        let Some(req) = request(Method::POST, &path, &pooled.credential, Some(body)) else {
            return Called::Unreachable;
        };
        match answered(&mut pooled.sender, req).await {
            Some((status, answer)) => {
                if status != 401 {
                    self.put(pooled);
                }
                Called::Answered { status, body: answer }
            }
            None => Called::Unreachable,
        }
    }
}

pub async fn call(door: &Door, name: &str, body: String) -> Called {
    if !plain_name(name) {
        return Called::Refused { why: name_refusal(name) };
    }
    let Some((mut sender, connection, credential)) = opened(door).await else {
        return Called::Unreachable;
    };
    let Some(request) = request(Method::POST, &format!("/v1/rpc/{name}"), &credential, Some(body)) else {
        return Called::Unreachable;
    };
    let exchange = answered(&mut sender, request);
    tokio::pin!(exchange);
    tokio::pin!(connection);
    let done = tokio::select! {
        biased;
        done = &mut exchange => done,
        _ = &mut connection => exchange.await,
    };
    match done {
        Some((status, body)) => Called::Answered { status, body },
        None => Called::Unreachable,
    }
}

async fn followed(sender: &mut SendRequest<Full<Bytes>>, request: Request<Full<Bytes>>, bound: usize, seen: &mut impl FnMut(String) -> bool) -> Ended {
    let Ok(response) = sender.send_request(request).await else {
        return Ended::Unreachable;
    };
    let status = response.status().as_u16();
    let mut body = response.into_body();
    if status != 200 {
        let bytes = body.collect().await.map(|collected| collected.to_bytes()).unwrap_or_default();
        return Ended::Refused { status, body: String::from_utf8_lossy(&bytes).into_owned() };
    }
    let mut held: Vec<u8> = Vec::new();
    while let Some(Ok(frame)) = body.frame().await {
        let Ok(data) = frame.into_data() else {
            return Ended::Closed;
        };
        // Search only the new frame. The unfinished line in held has already been scanned.
        for piece in data.split_inclusive(|byte| *byte == b'\n') {
            let terminated = piece.strip_suffix(b"\n");
            let bytes = terminated.unwrap_or(piece);
            if bytes.len() > bound - held.len() {
                return Ended::TooLong { bound };
            }
            held.extend_from_slice(bytes);
            if terminated.is_none() {
                break;
            }
            let text = String::from_utf8_lossy(&held).into_owned();
            held.clear();
            if !text.trim().is_empty() && !seen(text) {
                return Ended::Stopped;
            }
        }
    }
    Ended::Closed
}

pub async fn stream(door: &Door, route: Route, bound: usize, stop: impl Future<Output = ()>, mut seen: impl FnMut(String) -> bool) -> Ended {
    let Some((mut sender, connection, credential)) = opened(door).await else {
        return Ended::Unreachable;
    };
    let asked = match route {
        Route::Data => request(Method::GET, "/v1/data/stream", &credential, None),
        Route::Live { ask } => request(Method::POST, "/v1/live", &credential, Some(ask)),
        Route::Terminal { ask } => request(Method::POST, "/v1/terminals/stream", &credential, Some(ask)),
    };
    let Some(asked) = asked else {
        return Ended::Unreachable;
    };
    let reading = followed(&mut sender, asked, bound, &mut seen);
    tokio::pin!(stop);
    tokio::pin!(reading);
    tokio::pin!(connection);
    tokio::select! {
        biased;
        () = &mut stop => return Ended::Stopped,
        ended = &mut reading => return ended,
        _ = &mut connection => {},
    }
    tokio::select! {
        biased;
        () = &mut stop => Ended::Stopped,
        ended = reading => ended,
    }
}
