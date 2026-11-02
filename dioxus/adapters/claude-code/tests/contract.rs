#![allow(clippy::unwrap_used)]

use std::sync::Arc;
use tend_programs::{Credential, ModelId, Program, ProgramName, Route};

use tend_world::{FakeEnv, World};

fn on(model: &str) -> Route {
    Route { program: ProgramName::parse("claude-code").unwrap(), credential: Credential::Own, model: Some(ModelId::parse(model).unwrap()), effort: None }
}

/// This machine's world, its environment cut to what Claude Code needs to find itself and its
/// sign-in, so no key in the shell that runs the lane reaches the program.
fn world() -> World {
    let real = World::real();
    let env = FakeEnv::default();
    for key in ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM", "CLAUDE_CONFIG_DIR"] {
        if let Some(value) = real.env.var(key) {
            env.set(key, value);
        }
    }
    World { env: Arc::new(env), ..real }
}

/// The real Claude Code this machine has, signed in with the person's subscription, against C6's
/// suite. Checklist after a run: the person's `~/.claude` is unchanged (its settings, hooks and MCP
/// servers), and `ps -ww` while it runs shows no `TEND_SESSION_TOKEN` value in any argument.
#[tokio::test]
#[ignore = "manual lane: runs the installed Claude Code on this machine's Claude subscription (Haiku and Sonnet)"]
async fn manual_lane_the_installed_claude_code_passes_the_program_contract() {
    let world = world();
    let program = tend_claude_code::program(world.clone(), "/homes".into());
    tend_programs::contract::program(&program, [on("haiku"), on("sonnet")], &world).await;
    assert_eq!(program.name().as_str(), "claude-code");
}
