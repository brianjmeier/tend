//! What a program offers to run on, read as the TS daemon's managed discovery reads it
//! (`apps/daemon/src/conversations/managed-model-discovery.ts`): the program started with no
//! conversation, asked once over its own pipe or for what it prints, then ended. Tend never fetches
//! a provider itself.

use std::time::Duration;

use futures::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use futures::{FutureExt, StreamExt};
use serde_json::Value;
use tend_world::{Command, Exit, World};

use crate::ModelId;

/// How long a program has to answer, as the TS discovery's `DISCOVERY_MS`.
pub const ANSWER_WITHIN: Duration = Duration::from_secs(15);
/// The most lines a program may say before it answers, as the TS discovery reads.
pub const MOST_LINES: usize = 128;
/// The most models a picker holds, as the TS discovery's `MAX_ROWS`.
pub const MOST_MODELS: usize = 512;

/// What one line a program said makes of the exchange.
pub enum Heard<T> {
    /// Nothing yet: read its next line.
    Wait,
    /// Say these lines to it, then read its next.
    Say(Vec<Value>),
    Done(T),
}

/// Asks `name`'s `command` over its pipe: says each of `first`, then hands `heard` each JSON line it
/// says until `heard` is done, within `ANSWER_WITHIN` and `MOST_LINES`; why not, in words.
pub async fn ask<T>(w: &World, name: &str, command: Command, first: Vec<Value>, mut heard: impl FnMut(Value) -> Result<Heard<T>, String>) -> Result<T, String> {
    let mut piped = w.processes.pipe(command).await.map_err(|fault| format!("{name} would not start: {fault:?}"))?;
    let exchange = async {
        say(&mut piped.input, first).await?;
        let mut lines = BufReader::new(&mut piped.output).lines().take(MOST_LINES);
        while let Some(line) = lines.next().await {
            let frame = serde_json::from_str(&line.map_err(|error| error.to_string())?).map_err(|_| format!("{name} answered a line that is not JSON"))?;
            match heard(frame)? {
                Heard::Wait => {}
                Heard::Say(more) => say(&mut piped.input, more).await?,
                Heard::Done(done) => return Ok(done),
            }
        }
        Err(format!("{name} ended or said {MOST_LINES} lines without listing its models"))
    };
    let read = within(w, name, exchange).await;
    drop(piped);
    read
}

/// What `name`'s `command` printed, once it ended well within `ANSWER_WITHIN`; why not, in words.
pub async fn printed(w: &World, name: &str, command: Command) -> Result<String, String> {
    let ran = async {
        let output = w.processes.run(command).await;
        match output.exit {
            Exit::Code(0) => Ok(String::from_utf8_lossy(&output.stdout).into_owned()),
            Exit::NotStarted(why) => Err(format!("{name} would not start: {why}")),
            exit => Err(format!("{name} ended {exit:?} while listing its models")),
        }
    };
    within(w, name, ran).await
}

/// `ids` as a picker lists them: each once, in order, an id Tend cannot name left off; refused when
/// none is left or more than `MOST_MODELS`.
pub fn listed(name: &str, ids: impl IntoIterator<Item = String>) -> Result<Vec<ModelId>, String> {
    let mut models: Vec<ModelId> = Vec::new();
    for model in ids.into_iter().filter_map(|id| ModelId::parse(id).ok()) {
        if !models.contains(&model) {
            models.push(model);
        }
    }
    match models.len() {
        0 => Err(format!("{name} listed no models")),
        many if many > MOST_MODELS => Err(format!("{name} listed {many} models, more than the {MOST_MODELS} a picker holds")),
        _ => Ok(models),
    }
}

async fn say(input: &mut (dyn futures::io::AsyncWrite + Send + Unpin), lines: Vec<Value>) -> Result<(), String> {
    for line in lines {
        input.write_all(format!("{line}\n").as_bytes()).await.map_err(|error| error.to_string())?;
    }
    input.flush().await.map_err(|error| error.to_string())
}

async fn within<T>(w: &World, name: &str, work: impl Future<Output = Result<T, String>>) -> Result<T, String> {
    let deadline = w.timers.sleep_until(w.clock.now() + ANSWER_WITHIN);
    futures::select! {
        read = work.fuse() => read,
        () = deadline.fuse() => Err(format!("{name} did not list its models within {}s", ANSWER_WITHIN.as_secs())),
    }
}
