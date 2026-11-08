//! The daemon binary: binds the real machine and composes R2 on it.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::Arc;

use clap::{Parser, Subcommand, ValueEnum};
use tend_daemon::scopes::{ScopedProcesses, Scopes};
use tend_daemon::{Parts, Reach, TakeLanes, compose, link_socket, on_login_path, tracer};
use tend_git::Git;
use tend_link::{FarEnds, Lane, LinkCredential, Pipe};
use tend_programs::Program;
use tend_ssh_iap::SshConfig;
use tend_world::{Install, MachineId, Placement, World};

/// The Rust daemon.
#[derive(Parser)]
struct Args {
    /// The folder that holds the install: its data and its socket. Without it or `--checkout`, the
    /// install the person's install file names (`Configured`), and the machine it runs as.
    #[arg(long)]
    under: Option<PathBuf>,
    /// The checkout a development build was built in, as its app names it: the daemon runs on that
    /// checkout's install.
    #[arg(long, conflicts_with = "under")]
    checkout: Option<PathBuf>,
    /// Takes the link's credential from the first line of the input, as `start` hands it, instead of
    /// drawing one.
    #[arg(long, hide = true)]
    link_credential_on_stdin: bool,
    #[command(subcommand)]
    job: Option<Job>,
}

#[derive(Subcommand)]
enum Job {
    /// The far command another machine's link runs over ssh: hands this lane's connection to the
    /// daemon serving here, after the ready line the link waits for.
    Link { lane: LaneName },
    /// What another machine runs over ssh to start the daemon here: hands the link's credential on
    /// the input on to a daemon started apart from ssh, which takes over from one serving here.
    Start,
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

impl Args {
    fn placement(&self) -> Placement {
        match (&self.under, &self.checkout) {
            (Some(under), _) => Placement::Under(under.clone()),
            (None, Some(checkout)) => Placement::Checkout(checkout.clone()),
            (None, None) => Placement::Home,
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
    let world = World::real();
    let home = world.env.var("HOME").map(PathBuf::from).ok_or("the daemon has no HOME to find its install in")?;
    let (install, machine) = runtime.block_on(args.placement().resolve(&home, world.files.as_ref()))?;
    match args.job {
        Some(Job::Link { lane }) => {
            let handed = runtime.block_on(hand_over(&install, lane.into()));
            // The lane's stdin reader blocks until ssh closes its input; a lane the daemon let go of
            // ends now, so the link sees it end.
            runtime.shutdown_background();
            return handed;
        }
        Some(Job::Start) => return start(args, &install),
        None => {}
    }
    std::fs::create_dir_all(&install.data_dir).map_err(|error| format!("{}: {error}", install.data_dir.display()))?;
    let world = runtime.block_on(on_login_path(world));
    let credential = if args.link_credential_on_stdin { handed()? } else { LinkCredential::mint(&world) };
    let at = link_socket(&install);
    let lanes = world.clone();
    let mut parts = parts(&world, &install, machine, Box::new(move || far_ends(lanes, &at, credential)))?;
    parts.reach = reach(&world, &install);
    let author = on_path(&world, "git").and_then(|git| runtime.block_on(tracer::git_author(&world, &git)));
    let parts = match author {
        Some(author) => tracer::ogidoc_author(parts, author),
        None => parts,
    };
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

/// The link's far command: carries this lane between ssh and the daemon. P7's command already said
/// it is Tend; a byte said here before the daemon answers would make a machine with no daemon
/// serving look reached.
async fn hand_over(install: &Install, lane: Lane) -> Result<(), String> {
    let at = link_socket(install);
    tend_ssh_iap::hand_over(&at, lane, tokio::io::stdin(), tokio::io::stdout()).await.map_err(|error| format!("{}: {error}", at.display()))
}

/// The `start` job: starts this binary on the same install apart from ssh (its own process group,
/// writing to the install's `daemon.log`), handing it the credential this job's input names.
fn start(args: &Args, install: &Install) -> Result<(), String> {
    use std::io::Write;
    use std::os::unix::process::CommandExt;
    let credential = handed()?;
    std::fs::create_dir_all(&install.data_dir).map_err(|error| format!("{}: {error}", install.data_dir.display()))?;
    let log = std::fs::OpenOptions::new().create(true).append(true).open(install.data_dir.join("daemon.log")).map_err(|error| error.to_string())?;
    let mut daemon = std::process::Command::new(std::env::current_exe().map_err(|error| error.to_string())?);
    daemon.args(args.placement().args());
    let errors = log.try_clone().map_err(|error| error.to_string())?;
    daemon.arg("--link-credential-on-stdin").stdin(std::process::Stdio::piped()).stdout(log).stderr(errors).process_group(0);
    let mut started = daemon.spawn().map_err(|error| format!("the daemon could not start: {error}"))?;
    let mut input = started.stdin.take().ok_or("the daemon started without its input")?;
    input.write_all(format!("{}\n", credential.line()).as_bytes()).map_err(|error| format!("the daemon did not take the link's credential: {error}"))
}

/// The link's credential on this process's first input line, as D16's start or the `start` job hands it.
fn handed() -> Result<LinkCredential, String> {
    let mut line = String::new();
    std::io::stdin().read_line(&mut line).map_err(|error| format!("the link's credential: {error}"))?;
    LinkCredential::handed(line.trim_end_matches('\n')).ok_or_else(|| "the link's credential on the input is not one".to_owned())
}

/// Every lane other machines' links open to this one, taken at `at` in a folder only the person
/// can open, once it proves `credential`. Run inside the runtime: the listener is the runtime's.
fn far_ends(world: World, at: &Path, credential: LinkCredential) -> std::io::Result<FarEnds> {
    use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
    let folder = at.parent().ok_or_else(|| std::io::Error::other(format!("{} has no folder", at.display())))?;
    std::fs::DirBuilder::new().recursive(true).mode(0o700).create(folder)?;
    std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o700))?;
    tend_ssh_iap::ends(world, at, move |said: &[u8]| credential.proves(said))
}

/// P7's ssh to each machine the person links: the `ssh` first on the daemon's `PATH`, each lane
/// running the machine's staged build's `link` from its home folder.
fn reach(world: &World, install: &Install) -> Reach {
    let (world, remote) = (world.clone(), tend_machines::far_command(install));
    // An `ssh` that is not on the PATH fails each lane as ssh that could not start.
    let ssh = on_path(&world, "ssh").unwrap_or_else(|| PathBuf::from("ssh"));
    Arc::new(move |m: &MachineId, host: &str, credential: &LinkCredential| {
        let hosts = BTreeMap::from([(m.clone(), host.to_owned())]);
        let config = SshConfig { ssh: ssh.clone(), hosts, remote: remote.clone(), credential: credential.line().to_owned() };
        Arc::new(tend_ssh_iap::pipe(world.clone(), config)) as Arc<dyn Pipe>
    })
}

/// The first `name` on the daemon's `PATH`.
fn on_path(world: &World, name: &str) -> Option<PathBuf> {
    std::env::split_paths(&world.env.var("PATH")?).map(|dir| dir.join(name)).find(|candidate| candidate.is_file())
}

/// The real machine's parts: P1-P4 for the programs a session runs (each on the route D11 resolves,
/// a program's account homes in the install's `accounts/<program>`),
/// P6's git for its worktree, the helper beside this binary, and the
/// Safety gate (S17) judging every gated call.
/// shortcut: the tracer's stand-ins beside them, until each lands for real.
fn parts(world: &World, install: &Install, machine: MachineId, far: TakeLanes) -> Result<Parts, String> {
    let helper = std::env::current_exe().map_err(|error| error.to_string())?.with_file_name("tend-helper");
    let homes = |program: &str| install.data_dir.join("accounts").join(program);
    let shares = Arc::new(Scopes::new(world.clone(), cfg!(target_os = "linux")));
    let scoped = World { processes: Arc::new(ScopedProcesses { inner: world.processes.clone(), scopes: shares.clone() }), ..world.clone() };
    let programs: Vec<Arc<dyn Program>> = vec![
        Arc::new(tend_claude_code::program(scoped.clone(), homes("claude-code"))),
        Arc::new(tend_codex::program(scoped.clone(), homes("codex"))),
        Arc::new(tend_opencode::program(scoped.clone())),
        Arc::new(tend_pi::program(scoped, homes("pi"))),
    ];
    let build = concat!("tend-daemon-", env!("CARGO_PKG_VERSION"));
    let repo = tend_git::repo(world.clone(), git(world, install)?);
    let parts = tracer::parts(build, machine, programs, helper, Arc::new(repo), far).map(tracer::safety).map(tracer::home_tendies);
    let parts = parts.map(|parts| tracer::proxied_secrets(parts, proxied_secrets(install)));
    parts.map(|parts| tracer::memory_shares(parts, shares)).map_err(|error| error.to_string())
}

/// Where this machine keeps proxied MCP sign-ins: the login keychain on a Mac, else owner-only
/// files in the install's state folder.
fn proxied_secrets(install: &Install) -> Arc<dyn tool_proxied::SecretStore> {
    match cfg!(target_os = "macos") {
        true => Arc::new(tool_proxied::Keychain { security: PathBuf::from("/usr/bin/security"), service: install.own_name("proxied-mcp") }),
        false => Arc::new(tool_proxied::SecretFiles { folder: install.state_dir().join("proxied") }),
    }
}

/// How this machine runs git: the `git` first on the daemon's `PATH`, the clones in the install's
/// data folder and what Tend knows of them in a folder of its own there, and the variables git and the ssh it runs read for config, keys and the agent.
fn git(world: &World, install: &Install) -> Result<Git, String> {
    let program = on_path(world, "git").ok_or("no git on the daemon's PATH")?;
    let env = ["HOME", "PATH", "SSH_AUTH_SOCK"].into_iter().filter_map(|name| world.env.var(name).map(|value| (name.to_owned(), value))).collect();
    // shortcut: no credential helper, so an https remote that asks for credentials is unreachable;
    // name the person's helper here once R2 knows which one they use.
    Ok(Git { program, clones: install.data_dir.join("clones"), state: install.data_dir.join("git"), env, credential_helper: None })
}
