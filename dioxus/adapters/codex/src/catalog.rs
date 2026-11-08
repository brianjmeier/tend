//! Codex's models, read as the TS daemon's managed discovery reads them (`codexModelRows` in
//! `packages/tend/src/codex-transport.ts`): a `codex app-server` with no thread, initialized, asked
//! `model/list` page by page, then ended. A hidden model is left off.

use std::path::PathBuf;

use serde_json::{Value, json};
use tend_programs::models::{self, Heard, MOST_MODELS};
use tend_programs::{ModelId, World};
use tend_world::{Bytes, Command};

use crate::EXECUTABLE;

const NAME: &str = "Codex";
/// The most `model/list` pages read, as the TS discovery reads.
const MOST_PAGES: u64 = 19;

/// The models Codex offers in `cwd`, each its own id; why not, in words.
pub async fn models(w: &World, cwd: PathBuf) -> Result<Vec<ModelId>, String> {
    let command =
        Command { program: EXECUTABLE.into(), args: vec!["app-server".to_owned()], cwd, env: w.env.vars().into_iter().collect(), stdin: Bytes::new() };
    let hello = json!({ "id": 1, "method": "initialize", "params": { "clientInfo": { "name": "tend", "title": "Tend", "version": "0" }, "capabilities": {} } });
    let mut ids: Vec<String> = Vec::new();
    models::ask(w, NAME, command, vec![hello], |frame| {
        if frame.get("method").is_some() && frame.get("id").is_some() {
            return Err("Codex asked Tend a question while listing its models".to_owned());
        }
        let Some(id) = frame["id"].as_u64() else { return Ok(Heard::Wait) };
        if frame.get("error").is_some() {
            return Err(format!("Codex refused {}", if id == 1 { "initialize" } else { "model/list" }));
        }
        if id == 1 {
            return Ok(Heard::Say(vec![json!({ "method": "initialized" }), page(2, None)]));
        }
        let listed = frame["result"]["data"].as_array().ok_or("a Codex model/list page carried no list of models")?;
        ids.extend(listed.iter().filter(|model| model["hidden"] != true).filter_map(|model| model["id"].as_str().map(str::to_owned)));
        match frame["result"]["nextCursor"].as_str() {
            None => models::listed(NAME, ids.drain(..)).map(Heard::Done),
            Some(_) if id > MOST_PAGES => Err(format!("Codex's model list ran past {MOST_PAGES} pages")),
            Some(cursor) => Ok(Heard::Say(vec![page(id + 1, Some(cursor))])),
        }
    })
    .await
}

/// The `model/list` request for one page, after `cursor` when it names one.
fn page(id: u64, cursor: Option<&str>) -> Value {
    let mut params = json!({ "limit": MOST_MODELS, "includeHidden": false });
    if let Some(cursor) = cursor {
        params["cursor"] = json!(cursor);
    }
    json!({ "id": id, "method": "model/list", "params": params })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use futures::StreamExt;
    use futures::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use serde_json::{Value, json};
    use tend_world::{PipedProgram, Script};

    /// Codex answering each request it is sent with `answer`, and what it was sent.
    async fn asked(answer: impl Fn(&Value) -> Option<Value>) -> (Result<Vec<String>, String>, Vec<Value>) {
        let fake = tend_world::World::fake();
        fake.processes.script("codex", Script::Runs);
        let taken = fake.processes.piped();
        let reading = super::models(&fake.world, "/home".into());
        let talking = async {
            let PipedProgram { sent, says: mut out, .. } = taken.await;
            let mut lines = BufReader::new(sent).lines();
            let mut heard = Vec::new();
            while let Some(Ok(line)) = lines.next().await {
                let request: Value = serde_json::from_str(&line).unwrap();
                heard.push(request.clone());
                let Some(reply) = answer(&request) else { continue };
                if out.write_all(format!("{reply}\n").as_bytes()).await.is_err() {
                    break;
                }
            }
            heard
        };
        let (read, heard) = futures::join!(reading, talking);
        (read.map(|models| models.iter().map(ToString::to_string).collect()), heard)
    }

    fn lists(request: &Value) -> Option<Value> {
        let id = request["id"].as_u64()?;
        let result = match (request["method"].as_str()?, request["params"]["cursor"].as_str()) {
            ("initialize", _) => json!({}),
            ("model/list", None) => json!({ "data": [{ "id": "gpt-5", "displayName": "GPT-5" }, { "id": "old", "hidden": true }], "nextCursor": "p2" }),
            ("model/list", Some(_)) => json!({ "data": [{ "id": "gpt-5-mini", "displayName": "GPT-5 mini" }], "nextCursor": null }),
            _ => return None,
        };
        Some(json!({ "id": id, "result": result }))
    }

    #[tokio::test]
    async fn codex_is_initialized_then_asked_each_page_of_its_models_and_offers_the_visible_ones() {
        let (read, heard) = asked(lists).await;
        assert_eq!(read.unwrap(), ["gpt-5", "gpt-5-mini"]);
        let methods: Vec<&str> = heard.iter().filter_map(|request| request["method"].as_str()).collect();
        assert_eq!(methods, ["initialize", "initialized", "model/list", "model/list"]);
        assert_eq!(heard[3]["params"]["cursor"], "p2");
    }

    #[tokio::test]
    async fn a_codex_that_refuses_or_asks_back_is_said_in_words() {
        let refuses = |request: &Value| request["id"].as_u64().map(|id| json!({ "id": id, "error": { "message": "no" } }));
        assert_eq!(asked(refuses).await.0.unwrap_err(), "Codex refused initialize");
        let asks = |_: &Value| Some(json!({ "id": 9, "method": "item/approve" }));
        assert_eq!(asked(asks).await.0.unwrap_err(), "Codex asked Tend a question while listing its models");
    }
}
