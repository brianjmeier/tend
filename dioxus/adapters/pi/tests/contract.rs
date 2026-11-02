#![allow(clippy::unwrap_used)]

use tend_programs::{Credential, Effort, Program, ProgramName, Route};
use tend_world::World;

/// Pi's own default model at `effort`: a Pi model id is `provider/model`, which C2's `ModelId`
/// does not take yet (contract request filed), so the two routes differ by effort.
fn at(effort: &str) -> Route {
    Route { program: ProgramName::parse("pi").unwrap(), credential: Credential::Own, model: None, effort: Some(Effort::parse(effort).unwrap()) }
}

/// The real Pi this machine has, signed in on its own to the person's Claude subscription and to
/// nothing else, against C6's suite. Checklist after a run: the person's `~/.pi` is unchanged (its
/// settings, `mcp.json` and extensions), and `ps -ww` while it runs shows no `TEND_SESSION_TOKEN`
/// value in any argument.
#[tokio::test]
#[ignore = "manual lane: runs the installed Pi on its own sign-in to this machine's Claude subscription"]
async fn manual_lane_the_installed_pi_passes_the_program_contract() {
    let world = World::real();
    let program = tend_pi::program(world.clone(), "/homes".into());
    tend_programs::contract::program(&program, [at("low"), at("high")], &world).await;
    assert_eq!(program.name().as_str(), "pi");
}
