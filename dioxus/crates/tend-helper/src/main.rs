//! The helper's root: reads its command line and the session credential, binds the real world.

use std::io::Read;
use std::path::PathBuf;
use std::process::ExitCode;

use clap::Parser;
use tend_client::Client;
use tend_helper::{Hooked, Job, hook, mcp, rollback};
use tend_world::{Install, World};
use tokio::runtime::Runtime;

const USAGE: u8 = 64;
const CREDENTIAL: &str = "TEND_SESSION_TOKEN";

fn main() -> ExitCode {
    let credential = std::env::var(CREDENTIAL).unwrap_or_default();
    match Job::parse() {
        Job::Hook { socket, program } => {
            let hooked = run_hook(socket, &credential, &program);
            match &hooked {
                Hooked::Allowed => {}
                Hooked::Denied(answer) => println!("{answer}"),
                Hooked::Blocked(words) => eprintln!("{words}"),
            }
            ExitCode::from(hooked.status())
        }
        Job::Mcp { socket } => run_mcp(socket, &credential),
        Job::Rollback { under, generation } => run_rollback(&Install::under(&under), generation),
    }
}

fn run_rollback(install: &Install, generation: usize) -> ExitCode {
    let restored = runtime().and_then(|runtime| runtime.block_on(rollback(install, generation, &World::real())).map_err(|refusal| refusal.to_string()));
    match restored {
        Ok(revision) => {
            println!("Generation {generation} of the state document is back as revision {revision}; the one it replaced is kept as generation 1.");
            ExitCode::SUCCESS
        }
        Err(why) => {
            eprintln!("tend-helper rollback: {why}");
            ExitCode::FAILURE
        }
    }
}

/// The hook's answer; a helper that cannot even ask blocks the command too.
fn run_hook(socket: PathBuf, credential: &str, program: &str) -> Hooked {
    let mut stdin = String::new();
    let ready = std::io::stdin().read_to_string(&mut stdin).map_err(|error| format!("its hook input did not arrive: {error}")).and_then(|_| runtime());
    match ready {
        Ok(runtime) => runtime.block_on(hook(socket, credential, program, &stdin, &World::real())),
        Err(why) => Hooked::Blocked(format!("Tend could not judge this call, so it was blocked: {why}")),
    }
}

fn run_mcp(socket: PathBuf, credential: &str) -> ExitCode {
    if credential.is_empty() {
        eprintln!("tend-helper mcp: no session credential ({CREDENTIAL}); the MCP server speaks only for a Tend session.");
        return ExitCode::from(USAGE);
    }
    let daemon = match Client::for_session(socket, credential) {
        Ok(daemon) => daemon,
        Err(error) => {
            eprintln!("tend-helper mcp: {CREDENTIAL} is no credential: {error}");
            return ExitCode::from(USAGE);
        }
    };
    let served =
        runtime().and_then(|runtime| runtime.block_on(mcp(daemon, tokio::io::stdin(), tokio::io::stdout(), World::real())).map_err(|error| error.to_string()));
    match served {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("tend-helper mcp: {why}");
            ExitCode::FAILURE
        }
    }
}

fn runtime() -> Result<Runtime, String> {
    tokio::runtime::Builder::new_current_thread().enable_all().build().map_err(|error| error.to_string())
}
