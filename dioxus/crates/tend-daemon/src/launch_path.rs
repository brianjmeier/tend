//! The PATH programs start on: the daemon's own, then each folder the person's login shell adds,
//! read once at boot. A daemon started by the app or launchd inherits a short PATH, so a tool only the person's
//! shell profile puts on it (`~/.kiri/bin/docker`) would look not installed. What started the
//! daemon keeps first say: a program on both PATHs is the inherited one.
//!
//! `on_login_path` answers the world every module is composed on: its `Env` names that PATH, and
//! its `Processes` finds a program named without a folder on it, and starts one whose command
//! names no PATH on it. A shell that cannot tell it in time leaves the inherited PATH, logged once.

use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use std::collections::BTreeMap;
use tend_world::{BoxFuture, Command, Env, Exit, Files, GroupId, Output, Processes, SpawnFault, World};

/// How long the login shell has to tell its PATH.
pub const BUDGET: Duration = Duration::from_secs(10);
const MARK: &str = "__TEND_LAUNCH_PATH__";

/// `world` with the login shell's folders after the PATH the daemon inherited.
pub async fn on_login_path(world: World) -> World {
    let inherited = world.env.var("PATH").unwrap_or_default();
    let path = match told(&world).await {
        Ok(told) => joined(&inherited, &told),
        Err(why) => {
            tracing::warn!("the login shell {why}; programs start on the daemon's own PATH");
            inherited
        }
    };
    let dirs: Vec<PathBuf> = std::env::split_paths(&path).collect();
    let env = Arc::new(LaunchEnv { inner: world.env.clone(), path: path.clone() });
    let processes = Arc::new(LaunchProcesses { inner: world.processes.clone(), files: world.files.clone(), path, dirs });
    World { env, processes, ..world }
}

/// The PATH the person's login shell starts with.
async fn told(world: &World) -> Result<String, String> {
    let shell = world.env.var("SHELL").filter(|shell| !shell.is_empty()).ok_or("is not named: the daemon has no SHELL")?;
    let cwd = world.env.var("HOME").unwrap_or_else(|| "/".to_owned());
    let ask = format!("printf '{MARK}%s{MARK}' \"$PATH\"");
    let cmd = world.env.vars().into_iter().fold(Command::new(&shell, cwd).args(["-ilc", &ask]), |cmd, (key, value)| cmd.env(key, value));
    let deadline = world.timers.sleep_until(world.clock.now() + BUDGET);
    let out = futures::select! {
        out = world.processes.run(cmd).fuse() => out,
        () = deadline.fuse() => return Err(format!("{shell} did not tell its PATH within {} s", BUDGET.as_secs())),
    };
    if let Exit::NotStarted(why) = &out.exit {
        return Err(format!("{shell} did not start: {why}"));
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let path = text.split(MARK).nth(1).filter(|_| text.matches(MARK).count() >= 2).unwrap_or_default();
    match path.split(':').any(|dir| !dir.is_empty()) {
        true => Ok(path.to_owned()),
        false => Err(format!("{shell} told no PATH")),
    }
}

/// `first`'s folders, then each of `then`'s not already named, without empty ones.
fn joined(first: &str, then: &str) -> String {
    let mut dirs: Vec<&str> = Vec::new();
    for dir in first.split(':').chain(then.split(':')).filter(|dir| !dir.is_empty()) {
        if !dirs.contains(&dir) {
            dirs.push(dir);
        }
    }
    dirs.join(":")
}

struct LaunchEnv {
    inner: Arc<dyn Env>,
    path: String,
}

impl Env for LaunchEnv {
    fn vars(&self) -> BTreeMap<String, String> {
        let mut vars = self.inner.vars();
        vars.insert("PATH".to_owned(), self.path.clone());
        vars
    }
}

struct LaunchProcesses {
    inner: Arc<dyn Processes>,
    files: Arc<dyn Files>,
    path: String,
    dirs: Vec<PathBuf>,
}

impl LaunchProcesses {
    /// `cmd` with its program found on the PATH when it names no folder, and that PATH in its env
    /// when it sets none.
    async fn launched(&self, mut cmd: Command) -> Command {
        if let Some(found) = self.found(&cmd.program).await {
            cmd.program = found;
        }
        if !cmd.env.iter().any(|(key, _)| key == "PATH") {
            cmd.env.push(("PATH".to_owned(), self.path.clone()));
        }
        cmd
    }

    async fn found(&self, program: &Path) -> Option<PathBuf> {
        let mut parts = program.components();
        let (Some(Component::Normal(_)), None) = (parts.next(), parts.next()) else { return None };
        for dir in &self.dirs {
            let candidate = dir.join(program);
            if matches!(self.files.is_program(&candidate).await, Ok(true)) {
                return Some(candidate);
            }
        }
        None
    }
}

impl Processes for LaunchProcesses {
    fn run(&self, cmd: Command) -> BoxFuture<'_, Output> {
        async move { self.inner.run(self.launched(cmd).await).await }.boxed()
    }

    fn group(&self, cmd: Command) -> BoxFuture<'_, Result<tend_world::Group, SpawnFault>> {
        async move { self.inner.group(self.launched(cmd).await).await }.boxed()
    }

    fn pipe(&self, cmd: Command) -> BoxFuture<'_, Result<tend_world::Piped, SpawnFault>> {
        async move { self.inner.pipe(self.launched(cmd).await).await }.boxed()
    }

    fn kill(&self, group: &GroupId) -> bool {
        self.inner.kill(group)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use tend_world::{Bytes, Exit, Output};
    use tend_world::{FakeWorld, Script};

    use super::*;

    fn ends(stdout: &str) -> Script {
        Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::new() })
    }

    fn machine() -> FakeWorld {
        let fake = World::fake();
        fake.env.set("SHELL", "/bin/zsh");
        fake.env.set("HOME", "/Users/p");
        fake.env.set("PATH", "/usr/bin:/bin");
        fake
    }

    #[tokio::test]
    async fn a_tool_only_the_login_shell_puts_on_the_path_is_found_and_started_on_that_path() {
        let fake = machine();
        fake.processes.script("/bin/zsh", ends(&format!("profile noise\n{MARK}/Users/p/.kiri/bin:/usr/bin{MARK}")));
        fake.files.write_program(Path::new("/Users/p/.kiri/bin/docker"), Bytes::new()).await.unwrap();
        fake.processes.script("/Users/p/.kiri/bin/docker", ends("ok"));

        let world = on_login_path(fake.world.clone()).await;
        let out = world.processes.run(Command::new("docker", "/").args(["ps"])).await;

        assert!(out.succeeded(), "{out:?}");
        assert_eq!(world.env.var("PATH").as_deref(), Some("/usr/bin:/bin:/Users/p/.kiri/bin"));
        let ran = fake.processes.ran();
        let asked = &ran[0];
        assert_eq!((asked.program.as_path(), asked.args[0].as_str(), asked.cwd.as_path()), (Path::new("/bin/zsh"), "-ilc", Path::new("/Users/p")));
        let docker = ran.last().unwrap();
        assert_eq!(docker.program, Path::new("/Users/p/.kiri/bin/docker"));
        assert_eq!(docker.env, vec![("PATH".to_owned(), "/usr/bin:/bin:/Users/p/.kiri/bin".to_owned())]);
    }

    #[tokio::test]
    async fn a_program_on_the_inherited_path_wins_over_the_login_shells() {
        let fake = machine();
        fake.env.set("PATH", "/stand-in:/usr/bin");
        fake.processes.script("/bin/zsh", ends(&format!("{MARK}/usr/bin:/stand-in{MARK}")));
        for dir in ["/stand-in", "/usr/bin"] {
            fake.files.write_program(&Path::new(dir).join("ssh"), Bytes::new()).await.unwrap();
        }
        fake.processes.script("/stand-in/ssh", ends(""));

        let world = on_login_path(fake.world.clone()).await;
        world.processes.run(Command::new("ssh", "/")).await;

        assert_eq!(world.env.var("PATH").as_deref(), Some("/stand-in:/usr/bin"));
        assert_eq!(fake.processes.ran().pop().unwrap().program, Path::new("/stand-in/ssh"));
    }

    #[tokio::test]
    async fn a_command_that_names_its_own_program_and_path_starts_as_it_was_written() {
        let fake = machine();
        fake.processes.script("/bin/zsh", ends(&format!("{MARK}/opt/bin{MARK}")));
        fake.processes.script("/usr/bin/git", ends(""));

        let world = on_login_path(fake.world.clone()).await;
        world.processes.run(Command::new("/usr/bin/git", "/").env("PATH", "/only")).await;

        let git = fake.processes.ran().pop().unwrap();
        assert_eq!((git.program.as_path(), git.env), (Path::new("/usr/bin/git"), vec![("PATH".to_owned(), "/only".to_owned())]));
    }

    #[tokio::test]
    async fn a_shell_that_tells_no_path_leaves_the_inherited_one() {
        for said in ["", "no marks here", &format!("{MARK}{MARK}")] {
            let fake = machine();
            fake.processes.script("/bin/zsh", ends(said));
            let world = on_login_path(fake.world.clone()).await;
            assert_eq!(world.env.var("PATH").as_deref(), Some("/usr/bin:/bin"), "{said:?}");
        }
    }

    #[tokio::test]
    async fn a_shell_that_does_not_start_or_has_no_name_leaves_the_inherited_path() {
        let fake = machine();
        assert_eq!(on_login_path(fake.world.clone()).await.env.var("PATH").as_deref(), Some("/usr/bin:/bin"));

        let unnamed = World::fake();
        unnamed.env.set("PATH", "/usr/bin");
        assert_eq!(on_login_path(unnamed.world.clone()).await.env.var("PATH").as_deref(), Some("/usr/bin"));
        assert!(unnamed.processes.ran().is_empty());
    }

    #[tokio::test]
    async fn a_shell_that_hangs_past_its_budget_leaves_the_inherited_path() {
        let fake = machine();
        fake.processes.script("/bin/zsh", Script::Runs);
        let asked = tokio::spawn(on_login_path(fake.world.clone()));
        while fake.clock.sleeping() == 0 {
            tokio::task::yield_now().await;
        }
        fake.clock.advance(BUDGET);
        assert_eq!(asked.await.unwrap().env.var("PATH").as_deref(), Some("/usr/bin:/bin"));
    }
}
