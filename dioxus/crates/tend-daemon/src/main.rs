//! The daemon binary: binds the real machine and composes R2 on it.

use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;

use clap::Parser;
use tend_daemon::{Parts, compose, tracer};
use tend_git::Git;
use tend_programs::{Capabilities, FakeProgram};
use tend_world::{Install, MachineId, World};

/// The Rust daemon.
#[derive(Parser)]
struct Args {
    /// The folder that holds the install: its data and its socket.
    /// shortcut: required until D32's boot takes the Rust app's `Install` for this home or checkout.
    #[arg(long)]
    under: PathBuf,
}

fn main() -> ExitCode {
    let args = Args::parse();
    tracing_subscriber::fmt().with_writer(std::io::stderr).init();
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            tracing::error!("tend-daemon: {why}");
            ExitCode::FAILURE
        }
    }
}

fn run(args: &Args) -> Result<(), String> {
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().map_err(|error| error.to_string())?;
    let world = World::real();
    std::fs::create_dir_all(&args.under).map_err(|error| format!("{}: {error}", args.under.display()))?;
    let install = Install::under(&args.under);
    let parts = parts(&world, &install)?;
    runtime.block_on(async move {
        let daemon = compose(world, install.clone(), parts).await.map_err(|error| error.to_string())?;
        tracing::info!(socket = %install.socket.display(), "tend-daemon serving");
        daemon.run(stopped()).await.map_err(|error| error.to_string())
    })
}

/// Resolves when the person or the system asks the daemon to stop (SIGINT or SIGTERM). A daemon
/// that cannot watch for them serves until it is killed, and leaves its app's credential behind.
async fn stopped() {
    use tokio::signal::unix::{SignalKind, signal};
    let (Ok(mut interrupt), Ok(mut terminate)) = (signal(SignalKind::interrupt()), signal(SignalKind::terminate())) else {
        tracing::error!("tend-daemon: cannot watch for a stop signal; the app's credential stays until the next start");
        return std::future::pending().await;
    };
    tokio::select! {
        _ = interrupt.recv() => {}
        _ = terminate.recv() => {}
    }
}

/// shortcut: the tracer's parts. A scripted program until P2 (claude-code) lands.
fn parts(world: &World, install: &Install) -> Result<Parts, String> {
    let helper = std::env::current_exe().map_err(|error| error.to_string())?.with_file_name("tend-helper");
    let program = FakeProgram::new("claude-code".parse().map_err(|error| format!("{error}"))?, Capabilities::default(), world.clone());
    let machine = MachineId::parse("local").map_err(|error| error.to_string())?;
    let build = concat!("tend-daemon-", env!("CARGO_PKG_VERSION"));
    let repo = tend_git::repo(world.clone(), git(world, install)?);
    tracer::parts(build, machine, Arc::new(program), helper, Arc::new(repo)).map_err(|error| error.to_string())
}

/// How this machine runs git: the `git` first on the daemon's `PATH`, the clones in the install's
/// data folder, and the variables git and the ssh it runs read for config, keys and the agent.
fn git(world: &World, install: &Install) -> Result<Git, String> {
    let path = world.env.var("PATH").ok_or("the daemon has no PATH to find git on")?;
    let program =
        std::env::split_paths(&path).map(|dir| dir.join("git")).find(|candidate| candidate.is_file()).ok_or_else(|| format!("no git on PATH {path}"))?;
    let env = ["HOME", "PATH", "SSH_AUTH_SOCK"].into_iter().filter_map(|name| world.env.var(name).map(|value| (name.to_owned(), value))).collect();
    Ok(Git { program, clones: install.data_dir.join("clones"), env })
}
