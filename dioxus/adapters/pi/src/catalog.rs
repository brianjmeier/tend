//! Pi's model catalog, read as the TS daemon's managed discovery reads it
//! (`apps/daemon/src/conversations/managed-model-discovery.ts`, `piCatalogExchange` in
//! `packages/tend/src/pi-transport.ts`): a `pi --mode rpc --no-session` asked `get_available_models`
//! once, its models named `provider/id`, each once, then ended. Pi's own setup fetches what its
//! providers offer (litellm's among them, Brian 2026-10-14); Tend never fetches a provider itself.

use std::path::PathBuf;

use serde_json::{Value, json};
use tend_programs::models::{self, Heard};
use tend_programs::{ModelId, World};
use tend_world::{Bytes, Command};

use crate::EXECUTABLE;
use crate::launch::TAG_VARIABLE;

const ASKED: &str = "tend-catalog-models";

/// The models Pi offers, each `provider/id`, as Pi on `w`'s environment answers in `cwd`; why not,
/// in words, when it would not start, did not answer in time, refused, or listed none.
pub async fn models(w: &World, cwd: PathBuf) -> Result<Vec<ModelId>, String> {
    let mut env = w.env.vars();
    env.remove(TAG_VARIABLE);
    let args = ["--mode", "rpc", "--no-session"].map(str::to_owned).to_vec();
    let command = Command { program: EXECUTABLE.into(), args, cwd, env: env.into_iter().collect(), stdin: Bytes::new() };
    let asked = json!({ "type": "get_available_models", "id": ASKED });
    models::ask(w, "Pi", command, vec![asked], |frame| match frame["type"] == "response" && frame["id"] == ASKED {
        true => offered(&frame).map(Heard::Done),
        false => Ok(Heard::Wait),
    })
    .await
}

/// The models a `get_available_models` answer lists, each `provider/id` once.
fn offered(frame: &Value) -> Result<Vec<ModelId>, String> {
    if frame["success"] != true {
        return Err("Pi refused get_available_models".to_owned());
    }
    let listed = frame["data"]["models"].as_array().ok_or("Pi's model list answer carried no list of models")?;
    let mut ids = Vec::new();
    for (at, model) in listed.iter().enumerate() {
        let (Some(provider), Some(id)) = (model["provider"].as_str(), model["id"].as_str()) else {
            return Err(format!("Pi's model {} has no usable provider and id", at + 1));
        };
        ids.push(format!("{provider}/{id}"));
    }
    models::listed("Pi", ids)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use futures::StreamExt;
    use futures::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use serde_json::{Value, json};
    use tend_world::{FakeWorld, PipedProgram, Script};

    fn listing(models: Value) -> String {
        format!("{}\n", json!({ "type": "response", "id": super::ASKED, "command": "get_available_models", "success": true, "data": { "models": models } }))
    }

    async fn asked(fake: &FakeWorld, says: Vec<String>) -> (Result<Vec<String>, String>, Vec<String>) {
        fake.processes.script("pi", Script::Runs);
        let taken = fake.processes.piped();
        let reading = super::models(&fake.world, "/home".into());
        let talking = async {
            let PipedProgram { sent, says: mut out, .. } = taken.await;
            let heard: Value = serde_json::from_str(&BufReader::new(sent).lines().next().await.unwrap().unwrap()).unwrap();
            for line in says {
                out.write_all(line.as_bytes()).await.unwrap();
            }
            vec![heard["type"].as_str().unwrap().to_owned()]
        };
        let (read, heard) = futures::join!(reading, talking);
        (read.map(|models| models.iter().map(ToString::to_string).collect()), heard)
    }

    #[tokio::test]
    async fn pi_is_asked_for_its_models_over_rpc_and_each_is_named_provider_slash_id_once() {
        let fake = tend_world::World::fake();
        let models = json!([
            { "provider": "anthropic", "id": "claude-sonnet", "name": "Sonnet" },
            { "provider": "litellm", "id": "deepseek-v4" },
            { "provider": "anthropic", "id": "claude-sonnet" },
        ]);
        let status = format!("{}\n", json!({ "type": "extension_ui_request", "method": "setStatus" }));

        let (read, heard) = asked(&fake, vec![status, listing(models)]).await;

        assert_eq!(heard, ["get_available_models"]);
        assert_eq!(read.unwrap(), ["anthropic/claude-sonnet", "litellm/deepseek-v4"]);
        let ran = fake.processes.ran();
        assert!(ran.iter().any(|cmd| cmd.args == ["--mode", "rpc", "--no-session"]), "{ran:?}");
    }

    #[tokio::test]
    async fn a_pi_that_lists_nothing_or_refuses_is_said_in_words() {
        let fake = tend_world::World::fake();
        let (empty, _) = asked(&fake, vec![listing(json!([]))]).await;
        assert_eq!(empty.unwrap_err(), "Pi listed no models");

        let fake = tend_world::World::fake();
        let refused = format!("{}\n", json!({ "type": "response", "id": super::ASKED, "success": false }));
        let (refused, _) = asked(&fake, vec![refused]).await;
        assert_eq!(refused.unwrap_err(), "Pi refused get_available_models");
    }
}
