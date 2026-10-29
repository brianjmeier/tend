#![allow(clippy::unwrap_used)]

use tend_programs::{Credential, Effort, Program, ProgramName, Route};
use tend_world::World;

fn at(effort: &str) -> Route {
    Route { program: ProgramName::parse("opencode").unwrap(), credential: Credential::Own, model: None, effort: Some(Effort::parse(effort).unwrap()) }
}

/// The real OpenCode this machine has, on its own sign-in, against C6's suite. Not run from this
/// session: OpenCode signs in to its own providers, and real lanes here run only on the Claude subscription.
/// Checklist after a run: the person's `~/.config/opencode` is unchanged (its `opencode.json`, plugins and skills), and
/// `ps -ww` while it runs shows no `TEND_SESSION_TOKEN` value in any argument.
#[tokio::test]
#[ignore = "manual lane: runs the installed OpenCode on its own sign-in"]
async fn manual_lane_the_installed_opencode_passes_the_program_contract() {
    let world = World::real();
    let program = tend_opencode::program(world.clone());
    tend_programs::contract::program(&program, [at("low"), at("high")], &world).await;
    assert_eq!(program.name().as_str(), "opencode");
}
