//! Pi's model catalog, read as the TS daemon's managed discovery reads it
//! (`apps/daemon/src/conversations/managed-model-discovery.ts`, `piCatalogExchange` in
//! `packages/tend/src/pi-transport.ts`): a `pi --mode rpc --no-session` asked `get_available_models`
//! once, its models named `provider/id`, each once, then ended. Pi's own setup fetches what its
//! providers offer (litellm's among them, Brian 2026-10-14); Tend never fetches a provider itself.

use std::path::PathBuf;
use std::time::Duration;

use futures::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use futures::{FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{ModelId, World};
use tend_world::{Bytes, Command};

use crate::EXECUTABLE;
use crate::launch::TAG_VARIABLE;

/// How long Pi has to answer, as the TS discovery's `DISCOVERY_MS`.
const ANSWER_WITHIN: Duration = Duration::from_secs(15);
/// The most lines Pi may say before it answers, as the TS discovery reads.
const MOST_LINES: usize = 128;
/// The most models a picker holds, as the TS discovery's `MAX_ROWS`.
const MOST_MODELS: usize = 512;
const ASKED: &str = "tend-catalog-models";

/// The models Pi offers, each `provider/id`, as Pi on `w`'s environment answers in `cwd`; why not,
/// in words, when it would not start, did not answer in time, refused, or listed none.
pub async fn models(w: &World, cwd: PathBuf) -> Result<Vec<ModelId>, String> {
    let mut env = w.env.vars();
    env.remove(TAG_VARIABLE);
    let args = ["--mode", "rpc", "--no-session"].map(str::to_owned).to_vec();
    let command = Command { program: EXECUTABLE.into(), args, cwd, env: env.into_iter().collect(), stdin: Bytes::new() };
    let mut piped = w.processes.pipe(command).await.map_err(|fault| format!("Pi would not start: {fault:?}"))?;
    piped.input.write_all(format!("{}\n", json!({ "type": "get_available_models", "id": ASKED })).as_bytes()).await.map_err(|error| error.to_string())?;
    piped.input.flush().await.map_err(|error| error.to_string())?;
    let answered = async {
        let mut lines = BufReader::new(&mut piped.output).lines().take(MOST_LINES);
        while let Some(line) = lines.next().await {
            let frame: Value = serde_json::from_str(&line.map_err(|error| error.to_string())?).map_err(|_| "Pi answered a line that is not JSON".to_owned())?;
            if frame["type"] == "response" && frame["id"] == ASKED {
                return offered(&frame);
            }
        }
        Err(format!("Pi ended or said {MOST_LINES} lines without listing its models"))
    };
    let deadline = w.timers.sleep_until(w.clock.now() + ANSWER_WITHIN);
    let read = futures::select! {
        read = answered.fuse() => read,
        () = deadline.fuse() => Err(format!("Pi did not list its models within {}s", ANSWER_WITHIN.as_secs())),
    };
    drop(piped);
    read
}

/// The models a `get_available_models` answer lists, each `provider/id` once.
fn offered(frame: &Value) -> Result<Vec<ModelId>, String> {
    if frame["success"] != true {
        return Err("Pi refused get_available_models".to_owned());
    }
    let listed = frame["data"]["models"].as_array().ok_or("Pi's model list answer carried no list of models")?;
    let mut models: Vec<ModelId> = Vec::new();
    for (at, model) in listed.iter().enumerate() {
        let (Some(provider), Some(id)) = (model["provider"].as_str(), model["id"].as_str()) else {
            return Err(format!("Pi's model {} has no usable provider and id", at + 1));
        };
        let model = ModelId::parse(format!("{provider}/{id}")).map_err(|error| format!("Pi's model {}: {error}", at + 1))?;
        if !models.contains(&model) {
            models.push(model);
        }
    }
    match models.len() {
        0 => Err("Pi listed no models".to_owned()),
        many if many > MOST_MODELS => Err(format!("Pi listed {many} models, more than the {MOST_MODELS} a picker holds")),
        _ => Ok(models),
    }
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
