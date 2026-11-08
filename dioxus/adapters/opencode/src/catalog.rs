//! OpenCode's models, read as the TS daemon's managed discovery reads them (`opencodeModelRows`
//! in `apps/daemon/src/conversations/managed-model-discovery.ts`): `opencode --pure models`
//! printing one `provider/model` route a line.

use std::path::PathBuf;

use tend_programs::models;
use tend_programs::{ModelId, World};
use tend_world::{Bytes, Command};

use crate::EXECUTABLE;

const NAME: &str = "OpenCode";

/// The models OpenCode offers in `cwd`, each its `provider/model` route; why not, in words.
pub async fn models(w: &World, cwd: PathBuf) -> Result<Vec<ModelId>, String> {
    let args = ["--pure", "models"].map(str::to_owned).to_vec();
    let command = Command { program: EXECUTABLE.into(), args, cwd, env: w.env.vars().into_iter().collect(), stdin: Bytes::new() };
    let printed = models::printed(w, NAME, command).await?;
    let mut routes = Vec::new();
    for (at, line) in printed.lines().map(str::trim).filter(|line| !line.is_empty()).enumerate() {
        match line.split_once('/') {
            Some((provider, model)) if !provider.is_empty() && !model.is_empty() && !line.contains(char::is_whitespace) => routes.push(line.to_owned()),
            _ => return Err(format!("OpenCode's model line {} is not a provider/model route", at + 1)),
        }
    }
    models::listed(NAME, routes)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use tend_world::{Bytes, Exit, Output, Script};

    async fn printed(stdout: &str, exit: Exit) -> Result<Vec<String>, String> {
        let fake = tend_world::World::fake();
        let output = Output { exit, stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::new() };
        fake.processes.script("opencode", Script::Ends(output));
        let read = super::models(&fake.world, "/home".into()).await;
        let ran = fake.processes.ran();
        assert!(ran.iter().all(|command| command.args == ["--pure", "models"]), "{ran:?}");
        read.map(|models| models.iter().map(ToString::to_string).collect())
    }

    #[tokio::test]
    async fn opencode_offers_each_provider_slash_model_route_it_prints_once() {
        let read = printed("anthropic/claude-sonnet-5\nopenai/gpt-5\nanthropic/claude-sonnet-5\n", Exit::Code(0)).await;
        assert_eq!(read.unwrap(), ["anthropic/claude-sonnet-5", "openai/gpt-5"]);
    }

    #[tokio::test]
    async fn a_line_that_is_no_route_or_a_failed_run_is_said_in_words() {
        assert_eq!(printed("gpt-5\n", Exit::Code(0)).await.unwrap_err(), "OpenCode's model line 1 is not a provider/model route");
        assert_eq!(printed("", Exit::Code(1)).await.unwrap_err(), "OpenCode ended Code(1) while listing its models");
        assert_eq!(printed("", Exit::Code(0)).await.unwrap_err(), "OpenCode listed no models");
    }
}
