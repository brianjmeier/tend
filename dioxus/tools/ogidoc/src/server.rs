//! Ogidoc's own server, over its local HTTP API: its state, and the person's moves posted to it.

use serde_json::Value;
use tend_sdk::world::{Bytes, Http, HttpRequest, Method};

use crate::snapshot::{self, Snapshot};

/// Why a request to the server did not go through.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Fault {
    /// Nothing answered, or what answered could not be read.
    Down(String),
    /// The server answered and refused, in its words.
    Refused { status: u16, error: String },
}

impl Fault {
    pub fn words(&self) -> &str {
        match self {
            Fault::Down(why) | Fault::Refused { error: why, .. } => why,
        }
    }
}

pub struct Server<'a> {
    http: &'a dyn Http,
    base: String,
    name: &'a str,
}

impl<'a> Server<'a> {
    /// The server of the session `name` on `port`: one answering for another session is not it.
    pub fn at(http: &'a dyn Http, port: u16, name: &'a str) -> Server<'a> {
        Server { http, base: format!("http://127.0.0.1:{port}"), name }
    }

    /// Ogidoc's state now.
    ///
    /// # Errors
    /// When the server is down, refuses, answers a state this tool cannot read, or answers for
    /// another session, as a port taken again after the session's server died would.
    pub async fn state(&self) -> Result<Snapshot, Fault> {
        let request = HttpRequest { method: Method::Get, url: format!("{}/api/state", self.base), headers: Vec::new(), body: Bytes::new() };
        let body = self.send(request).await?;
        let value: Value = serde_json::from_slice(&body).map_err(|error| Fault::Down(format!("Ogidoc's state is not JSON: {error}")))?;
        let snapshot = snapshot::decode(value).map_err(Fault::Down)?;
        match snapshot.name == self.name {
            true => Ok(snapshot),
            false => Err(Fault::Down(format!("the server on this port runs {}, not {}", snapshot.name, self.name))),
        }
    }

    /// Posts `body` to `path`, one of the person's moves.
    ///
    /// # Errors
    /// When the server is down or refuses the move.
    pub async fn post(&self, path: &str, body: &Value) -> Result<(), Fault> {
        let request = HttpRequest {
            method: Method::Post,
            url: format!("{}{path}", self.base),
            headers: vec![("content-type".to_owned(), "application/json".to_owned())],
            body: Bytes::from(body.to_string()),
        };
        self.send(request).await.map(drop)
    }

    async fn send(&self, request: HttpRequest) -> Result<Bytes, Fault> {
        let response = self.http.send(request).await.map_err(|fault| Fault::Down(format!("Ogidoc's server does not answer: {fault:?}")))?;
        if (200..300).contains(&response.status) {
            return Ok(response.body);
        }
        let error = serde_json::from_slice::<Value>(&response.body)
            .ok()
            .and_then(|said| said.get("error").and_then(Value::as_str).map(str::to_owned))
            .unwrap_or_else(|| format!("Ogidoc answered {}.", response.status));
        Err(Fault::Refused { status: response.status, error })
    }
}
