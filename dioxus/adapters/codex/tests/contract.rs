#![allow(clippy::unwrap_used)]

use tend_programs::{Credential, Effort, Program, ProgramName, Route};
use tend_world::World;

fn at(effort: &str) -> Route {
    Route { program: ProgramName::parse("codex").unwrap(), credential: Credential::Own, model: None, effort: Some(Effort::parse(effort).unwrap()) }
}

/// The real Codex this machine has, on its own sign-in, against C6's suite. Not run from this
/// session: Codex signs in to OpenAI, and real lanes here run only on the Claude subscription.
/// Checklist after a run: the person's `~/.codex` is unchanged (its `config.toml` and skills), and
/// `ps -ww` while it runs shows no `TEND_SESSION_TOKEN` value in any argument.
#[tokio::test]
#[ignore = "manual lane: runs the installed Codex on its own sign-in"]
async fn manual_lane_the_installed_codex_passes_the_program_contract() {
    let world = World::real();
    let program = tend_codex::program(world.clone(), "/homes".into());
    tend_programs::contract::program(&program, [at("low"), at("high")], &world).await;
    assert_eq!(program.name().as_str(), "codex");
}
