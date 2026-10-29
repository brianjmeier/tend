//! The helper's root: reads its command line and the session credential, binds the real world.

use std::process::ExitCode;

use clap::Parser;
use tend_helper::{Daemon, HOOK_BLOCKS, Job, hook, mcp};
use tend_world::World;

const USAGE: u8 = 64;

fn main() -> ExitCode {
    match Job::parse() {
        Job::Hook { program } => {
            eprintln!("{}", hook(&program));
            ExitCode::from(HOOK_BLOCKS)
        }
        Job::Mcp { socket } => {
            let Some(credential) = std::env::var("TEND_SESSION_TOKEN").ok().filter(|token| !token.is_empty()) else {
                eprintln!("tend-helper mcp: no session credential (TEND_SESSION_TOKEN); the MCP server speaks only for a Tend session.");
                return ExitCode::from(USAGE);
            };
            let daemon = match Daemon::new(socket, &credential) {
                Ok(daemon) => daemon,
                Err(error) => {
                    eprintln!("tend-helper mcp: TEND_SESSION_TOKEN is no credential: {error}");
                    return ExitCode::from(USAGE);
                }
            };
            let runtime = match tokio::runtime::Builder::new_current_thread().enable_all().build() {
                Ok(runtime) => runtime,
                Err(error) => {
                    eprintln!("tend-helper mcp: {error}");
                    return ExitCode::FAILURE;
                }
            };
            let served = runtime.block_on(async { mcp(daemon, tokio::io::stdin(), tokio::io::stdout(), World::real()).await });
            match served {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("tend-helper mcp: {error}");
                    ExitCode::FAILURE
                }
            }
        }
    }
}
