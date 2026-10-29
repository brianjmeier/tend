//! Replay fixtures of outside APIs. Only `Recorder` writes one, sitting in the real `World::http`
//! path of a run against the real service; each carries the API's version, the date it was
//! recorded and a checksum, so a fixture edited by hand fails to load.

use std::io;
use std::path::Path;
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tend_wire::next::At;
use tend_world::{BoxFuture, Bytes, FakeHttp, Files, Http, HttpFault, HttpRequest, HttpResponse, Method};

use super::lock;

/// One request and the answer it got. A request's headers are never kept: they carry the
/// credentials. Bodies are kept as text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Exchange {
    #[serde(with = "verb")]
    pub method: Method,
    pub url: String,
    pub request: String,
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub response: String,
}

/// What an API answered, which version of it, and when.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Fixture {
    pub api: String,
    pub version: String,
    pub recorded: At,
    pub exchanges: Vec<Exchange>,
    /// `sha256:` and the hex digest of everything above, as JSON.
    pub checksum: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FixtureFault {
    Malformed(String),
    /// What it holds is not what was recorded.
    Edited {
        says: String,
        holds: String,
    },
}

#[derive(Serialize)]
struct Summed<'a> {
    api: &'a str,
    version: &'a str,
    recorded: &'a At,
    exchanges: &'a [Exchange],
}

fn checksum(api: &str, version: &str, recorded: &At, exchanges: &[Exchange]) -> String {
    let json = serde_json::to_vec(&Summed { api, version, recorded, exchanges }).unwrap_or_default();
    let hex: String = Sha256::digest(json).iter().map(|byte| format!("{byte:02x}")).collect();
    format!("sha256:{hex}")
}

impl Fixture {
    pub fn parse(bytes: &[u8]) -> Result<Fixture, FixtureFault> {
        let fixture: Fixture = serde_json::from_slice(bytes).map_err(|error| FixtureFault::Malformed(error.to_string()))?;
        let holds = checksum(&fixture.api, &fixture.version, &fixture.recorded, &fixture.exchanges);
        match holds == fixture.checksum {
            true => Ok(fixture),
            false => Err(FixtureFault::Edited { says: fixture.checksum, holds }),
        }
    }

    /// Scripts `http` to answer each recorded request as it was answered, in the recorded order.
    pub fn replay(&self, http: &FakeHttp) {
        for exchange in &self.exchanges {
            let response = HttpResponse { status: exchange.status, headers: exchange.headers.clone(), body: Bytes::from(exchange.response.clone()) };
            http.respond(exchange.method, exchange.url.clone(), Ok(response));
        }
    }

    fn to_bytes(&self) -> Vec<u8> {
        serde_json::to_vec_pretty(self).unwrap_or_default()
    }
}

/// Wraps the real HTTP of a run against the real service, keeping every answered exchange.
pub struct Recorder {
    http: Arc<dyn Http>,
    api: String,
    version: String,
    kept: Mutex<Vec<Exchange>>,
}

impl Recorder {
    pub fn new(http: Arc<dyn Http>, api: impl Into<String>, version: impl Into<String>) -> Recorder {
        Recorder { http, api: api.into(), version: version.into(), kept: Mutex::default() }
    }

    /// Every exchange so far, as a fixture recorded at `at`.
    pub fn fixture(&self, at: At) -> Fixture {
        let exchanges = lock(&self.kept).clone();
        let checksum = checksum(&self.api, &self.version, &at, &exchanges);
        Fixture { api: self.api.clone(), version: self.version.clone(), recorded: at, exchanges, checksum }
    }

    pub async fn write(&self, files: &dyn Files, to: &Path, at: At) -> io::Result<()> {
        files.write_atomic(to, Bytes::from(self.fixture(at).to_bytes())).await
    }
}

impl Http for Recorder {
    fn send(&self, req: HttpRequest) -> BoxFuture<'_, Result<HttpResponse, HttpFault>> {
        async move {
            let (method, url, request) = (req.method, req.url.clone(), String::from_utf8_lossy(&req.body).into_owned());
            let answer = self.http.send(req).await;
            if let Ok(got) = &answer {
                let headers = got.headers.iter().filter(|(name, _)| !name.eq_ignore_ascii_case("set-cookie")).cloned().collect();
                let response = String::from_utf8_lossy(&got.body).into_owned();
                lock(&self.kept).push(Exchange { method, url, request, status: got.status, headers, response });
            }
            answer
        }
        .boxed()
    }
}

mod verb {
    use serde::de::Error;
    use serde::{Deserialize, Deserializer, Serializer};
    use tend_world::Method;

    pub fn serialize<S: Serializer>(method: &Method, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(match method {
            Method::Get => "GET",
            Method::Post => "POST",
            Method::Put => "PUT",
            Method::Patch => "PATCH",
            Method::Delete => "DELETE",
        })
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Method, D::Error> {
        match String::deserialize(d)?.as_str() {
            "GET" => Ok(Method::Get),
            "POST" => Ok(Method::Post),
            "PUT" => Ok(Method::Put),
            "PATCH" => Ok(Method::Patch),
            "DELETE" => Ok(Method::Delete),
            other => Err(D::Error::custom(format!("not an HTTP method: {other}"))),
        }
    }
}
