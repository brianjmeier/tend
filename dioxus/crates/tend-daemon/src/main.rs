//! The daemon binary: binds the real machine and composes R2 on it.

use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::Arc;

use clap::{Parser, Subcommand, ValueEnum};
use tend_daemon::{Parts, TakeLanes, compose, link_socket, tracer};
use tend_git::Git;
use tend_link::{FarEnds, Lane, LinkCredential};
use tend_programs::Program;
use tend_world::{Install, MachineId, World};

/// The Rust daemon.
#[derive(Parser)]
struct Args {
    /// The folder that holds the install: its data and its socket.
    /// shortcut: required until D32's boot takes the Rust app's `Install` for this home or checkout.
    #[arg(long)]
    under: PathBuf,
    #[command(subcommand)]
    job: Option<Job>,
}

#[derive(Subcommand)]
enum Job {
    /// The far command another machine's link runs over ssh: hands this lane's connection to the
    /// daemon serving here, after the ready line the link waits for.
    Link { lane: LaneName },
}

/// A lane as the link's ssh command names it.
#[derive(Clone, Copy, ValueEnum)]
enum LaneName {
    Control,
    Streams,
    Bulk,
}

impl From<LaneName> for Lane {
    fn from(name: LaneName) -> Lane {
        match name {
            LaneName::Control => Lane::Control,
            LaneName::Streams => Lane::Streams,
            LaneName::Bulk => Lane::Bulk,
        }
    }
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
    let install = Install::under(&args.under);
    if let Some(Job::Link { lane }) = args.job {
        return runtime.block_on(hand_over(&install, lane.into()));
    }
    let world = World::real();
    std::fs::create_dir_all(&args.under).map_err(|error| format!("{}: {error}", args.under.display()))?;
    let at = link_socket(&install);
    let lanes = world.clone();
    let parts = parts(&world, &install, Box::new(move || far_ends(lanes, &at)))?;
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

/// The link's far command: says it is Tend, then carries this lane between ssh and the daemon.
async fn hand_over(install: &Install, lane: Lane) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    let mut to = tokio::io::stdout();
    to.write_all(tend_ssh_iap::READY).await.map_err(|error| error.to_string())?;
    to.flush().await.map_err(|error| error.to_string())?;
    let at = link_socket(install);
    tend_ssh_iap::hand_over(&at, lane, tokio::io::stdin(), to).await.map_err(|error| format!("{}: {error}", at.display()))
}

/// Every lane other machines' links open to this one, taken at `at` in a folder only the person
/// can open. Run inside the runtime: the listener is the runtime's.
fn far_ends(world: World, at: &Path) -> std::io::Result<FarEnds> {
    use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
    let folder = at.parent().ok_or_else(|| std::io::Error::other(format!("{} has no folder", at.display())))?;
    std::fs::DirBuilder::new().recursive(true).mode(0o700).create(folder)?;
    std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o700))?;
    let credential = LinkCredential::mint(&world);
    // shortcut: no near daemon learns this start's credential, so no lane proves itself, until D16
    // starts this daemon over ssh and hands the credential to both ends.
    tend_ssh_iap::ends(world, at, move |said: &[u8]| credential.proves(said))
}

/// The real machine's parts: P1-P4 for the programs a session runs (each on the route D11 resolves,
/// a program's account homes in the install's `accounts/<program>`),
/// P5's zellij for its pane, P6's git for its worktree, and the helper beside this binary.
/// shortcut: the tracer's stand-ins beside them, until each lands for real.
fn parts(world: &World, install: &Install, far: TakeLanes) -> Result<Parts, String> {
    let helper = std::env::current_exe().map_err(|error| error.to_string())?.with_file_name("tend-helper");
    let homes = |program: &str| install.data_dir.join("accounts").join(program);
    let programs: Vec<Arc<dyn Program>> = vec![
        Arc::new(tend_claude_code::program(world.clone(), homes("claude-code"))),
        Arc::new(tend_codex::program(world.clone(), homes("codex"))),
        Arc::new(tend_opencode::program(world.clone())),
        Arc::new(tend_pi::program(world.clone(), homes("pi"))),
    ];
    let machine = MachineId::parse("local").map_err(|error| error.to_string())?;
    let build = concat!("tend-daemon-", env!("CARGO_PKG_VERSION"));
    let repo = tend_git::repo(world.clone(), git(world, install)?);
    let terminal = tend_zellij::terminal(world.clone());
    tracer::parts(build, machine, programs, helper, Arc::new(repo), Arc::new(terminal), far).map_err(|error| error.to_string())
}

/// How this machine runs git: the `git` first on the daemon's `PATH`, the clones in the install's
/// data folder and what Tend knows of them in a folder of its own there, and the variables git and the ssh it runs read for config, keys and the agent.
fn git(world: &World, install: &Install) -> Result<Git, String> {
    let path = world.env.var("PATH").ok_or("the daemon has no PATH to find git on")?;
    let program =
        std::env::split_paths(&path).map(|dir| dir.join("git")).find(|candidate| candidate.is_file()).ok_or_else(|| format!("no git on PATH {path}"))?;
    let env = ["HOME", "PATH", "SSH_AUTH_SOCK"].into_iter().filter_map(|name| world.env.var(name).map(|value| (name.to_owned(), value))).collect();
    // shortcut: no credential helper, so an https remote that asks for credentials is unreachable;
    // name the person's helper here once R2 knows which one they use.
    Ok(Git { program, clones: install.data_dir.join("clones"), state: install.data_dir.join("git"), env, credential_helper: None })
}
