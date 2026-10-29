//! The daemon binary: binds the real machine and composes R2 on it.

use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;

use clap::Parser;
use tend_daemon::{Parts, compose, tracer};
use tend_programs::{Capabilities, FakeProgram};
use tend_repo::FakeRepo;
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
    let parts = parts(&world)?;
    std::fs::create_dir_all(&args.under).map_err(|error| format!("{}: {error}", args.under.display()))?;
    let install = Install::under(&args.under);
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

/// shortcut: the tracer's parts. A scripted program until P2 (claude-code) lands, and no repository
/// until P6 (git).
fn parts(world: &World) -> Result<Parts, String> {
    let helper = std::env::current_exe().map_err(|error| error.to_string())?.with_file_name("tend-helper");
    let program = FakeProgram::new("claude-code".parse().map_err(|error| format!("{error}"))?, Capabilities::default(), world.clone());
    let machine = MachineId::parse("local").map_err(|error| error.to_string())?;
    let build = concat!("tend-daemon-", env!("CARGO_PKG_VERSION"));
    tracer::parts(build, machine, Arc::new(program), helper, Arc::new(FakeRepo::default())).map_err(|error| error.to_string())
}
