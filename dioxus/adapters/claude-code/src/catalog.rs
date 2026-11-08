//! Claude Code's models, read as the TS daemon's managed discovery reads them
//! (`claudeCatalogInventoryFromFrame` in `packages/tend/src/claude-code-transport.ts`): a
//! `claude -p` speaking `stream-json` with no session, asked `initialize` once, then ended.

use std::path::PathBuf;

use serde_json::{Value, json};
use tend_programs::models::{self, Heard};
use tend_programs::{ModelId, World};
use tend_world::{Bytes, Command};

use crate::EXECUTABLE;

const ASKED: &str = "tend-model-catalog";
/// The model Claude Code picks for itself, listed only when no other row resolves to it.
const OWN_PICK: &str = "default";
const NAME: &str = "Claude Code";

/// The models Claude Code offers in `cwd`, each its own model value; why not, in words.
pub async fn models(w: &World, cwd: PathBuf) -> Result<Vec<ModelId>, String> {
    let args = ["-p", "--safe-mode", "--no-session-persistence", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"];
    let command =
        Command { program: EXECUTABLE.into(), args: args.map(str::to_owned).to_vec(), cwd, env: w.env.vars().into_iter().collect(), stdin: Bytes::new() };
    let asked = json!({ "type": "control_request", "request_id": ASKED, "request": { "subtype": "initialize" } });
    models::ask(w, NAME, command, vec![asked], |frame| match frame["type"].as_str() {
        Some("system") => Ok(Heard::Wait),
        _ => offered(&frame).map(Heard::Done),
    })
    .await
}

/// The models an `initialize` answer lists.
fn offered(frame: &Value) -> Result<Vec<ModelId>, String> {
    let envelope = &frame["response"];
    if frame["type"] != "control_response" || envelope["request_id"] != ASKED {
        return Err("Claude Code's first line was not the answer to Tend's model request".to_owned());
    }
    if envelope["subtype"] != "success" {
        return Err("Claude Code refused Tend's model request".to_owned());
    }
    let listed = envelope["response"]["models"].as_array().ok_or("Claude Code's answer carried no list of models")?;
    let resolves = |model: &Value| model["resolvedModel"].as_str().map(str::to_owned);
    let elsewhere = |pick: &Value| {
        resolves(pick).is_some_and(|resolved| listed.iter().any(|model| model["value"] != OWN_PICK && resolves(model).as_ref() == Some(&resolved)))
    };
    let values = listed.iter().filter(|model| model["value"] != OWN_PICK || !elsewhere(model)).filter_map(|model| model["value"].as_str().map(str::to_owned));
    models::listed(NAME, values)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use futures::StreamExt;
    use futures::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use serde_json::{Value, json};
    use tend_world::{PipedProgram, Script};

    async fn asked(answer: Value) -> (Result<Vec<String>, String>, Value) {
        let fake = tend_world::World::fake();
        fake.processes.script("claude", Script::Runs);
        let taken = fake.processes.piped();
        let reading = super::models(&fake.world, "/home".into());
        let talking = async {
            let PipedProgram { sent, says: mut out, .. } = taken.await;
            let heard: Value = serde_json::from_str(&BufReader::new(sent).lines().next().await.unwrap().unwrap()).unwrap();
            let status = json!({ "type": "system", "subtype": "init" });
            out.write_all(format!("{status}\n{answer}\n").as_bytes()).await.unwrap();
            heard
        };
        let (read, heard) = futures::join!(reading, talking);
        (read.map(|models| models.iter().map(ToString::to_string).collect()), heard)
    }

    fn answered(models: Value) -> Value {
        json!({ "type": "control_response", "response": { "subtype": "success", "request_id": super::ASKED, "response": { "models": models } } })
    }

    #[tokio::test]
    async fn claude_code_is_asked_initialize_and_offers_each_model_value_and_its_own_pick_only_when_nothing_else_resolves_to_it() {
        let models = json!([
            { "value": "default", "displayName": "Default", "resolvedModel": "claude-opus-5-5" },
            { "value": "opus", "displayName": "Opus", "resolvedModel": "claude-opus-5-5" },
            { "value": "haiku", "displayName": "Haiku" },
        ]);
        let (read, heard) = asked(answered(models)).await;
        assert_eq!(heard["request"]["subtype"], "initialize");
        assert_eq!(read.unwrap(), ["opus", "haiku"]);

        let (read, _) = asked(answered(json!([{ "value": "default", "displayName": "Default", "resolvedModel": "claude-sonnet-5" }]))).await;
        assert_eq!(read.unwrap(), ["default"]);
    }

    #[tokio::test]
    async fn a_refused_or_foreign_answer_is_said_in_words() {
        let refused = json!({ "type": "control_response", "response": { "subtype": "error", "request_id": super::ASKED } });
        assert_eq!(asked(refused).await.0.unwrap_err(), "Claude Code refused Tend's model request");
        let foreign = json!({ "type": "assistant" });
        assert_eq!(asked(foreign).await.0.unwrap_err(), "Claude Code's first line was not the answer to Tend's model request");
    }
}
