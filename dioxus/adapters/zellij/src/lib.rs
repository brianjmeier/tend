//! The zellij adapter of `Terminal`: each pane is a zellij session of its own, created in the
//! background from a layout that runs the pane's program, and attached through a pseudo-terminal
//! this adapter holds. Sessions live under the same socket folder as today's TS
//! (`/tmp/tend-zellij-<uid>`), so a pane the TS daemon opened can be taken over. A pane's
//! environment goes into a private wrapper script, never into the layout, which `ps` shows.

mod pty;

use std::path::{Path, PathBuf};

use tend_terminal::{Attach, BoxFuture, Bytes, Command, PaneFault, PaneId, PaneSpec, Terminal, World};
use tend_world::{Exit, Output};

/// The program on the daemon's `PATH`, as the person installed it (0.44.1 or newer: `--layout-string`).
pub(crate) const EXECUTABLE: &str = "zellij";

/// What zellij says when it has no session at all, which is no failure.
const NONE_RUNNING: &str = "No active zellij sessions found.";

pub struct Zellij {
    world: World,
    /// zellij's own environment: its socket folder, and the daemon's `PATH` and `HOME`.
    env: Vec<(String, String)>,
    wrappers: PathBuf,
}

/// zellij on this machine, for this user, on `w`'s processes and files.
pub fn terminal(w: World) -> Zellij {
    let uid = rustix::process::getuid().as_raw();
    let inherited = ["PATH", "HOME"].into_iter().filter_map(|key| w.env.var(key).map(|value| (key.to_owned(), value)));
    let mut env: Vec<(String, String)> = inherited.collect();
    env.push(("ZELLIJ_SOCKET_DIR".to_owned(), format!("/tmp/tend-zellij-{uid}")));
    Zellij::on(w, env, PathBuf::from(format!("/tmp/tend-zellij-env-{uid}")))
}

/// Why zellij failed, in its words: its stderr, or why it never started.
fn why(output: &Output) -> String {
    match &output.exit {
        Exit::NotStarted(why) => why.clone(),
        _ => String::from_utf8_lossy(&output.stderr).trim().to_owned(),
    }
}

/// A string as KDL writes one.
fn kdl(value: &str) -> String {
    format!("{value:?}")
}

/// The layout of a session whose one pane runs `program` in `cwd`.
pub(crate) fn layout(name: &str, program: &Path, args: &[String], cwd: &Path) -> String {
    let program = program.display().to_string();
    let attributes = format!("name={} borderless=true command={} cwd={}", kdl(name), kdl(&program), kdl(&cwd.display().to_string()));
    let pane = match args {
        [] => format!("  pane {attributes}"),
        args => format!("  pane {attributes} {{\n    args {}\n  }}", args.iter().map(|arg| kdl(arg)).collect::<Vec<_>>().join(" ")),
    };
    format!("layout {{\n{pane}\n}}\nshow_startup_tips false\nshow_release_notes false\n")
}

/// The wrapper that sets a pane's environment and runs its program, or why it cannot.
pub(crate) fn wrapper(env: &[(String, String)]) -> Result<String, PaneFault> {
    let mut script = String::from("#!/bin/sh\n");
    for (key, value) in env {
        let named = key.chars().next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_') && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
        if !named {
            return Err(PaneFault::Unavailable(format!("a pane's environment cannot carry the name {key:?}")));
        }
        script.push_str(&format!("export {key}='{}'\n", value.replace('\'', r"'\''")));
    }
    script.push_str("exec \"$@\"\n");
    Ok(script)
}

impl Zellij {
    pub(crate) fn on(world: World, env: Vec<(String, String)>, wrappers: PathBuf) -> Zellij {
        Zellij { world, env, wrappers }
    }

    fn zellij(&self, args: &[&str]) -> Command {
        let mut command = Command::new(EXECUTABLE, "/").args(args.iter().copied());
        command.env = self.env.clone();
        command
    }

    fn wrapper_of(&self, pane: &PaneId) -> PathBuf {
        self.wrappers.join(format!("{}.sh", pane.as_str()))
    }

    /// The sessions zellij has running, by name.
    async fn running(&self) -> Result<Vec<String>, PaneFault> {
        let listed = self.world.processes.run(self.zellij(&["list-sessions", "--no-formatting"])).await;
        let said = String::from_utf8_lossy(&listed.stdout).into_owned();
        if !listed.succeeded() && said.trim().is_empty() && String::from_utf8_lossy(&listed.stderr).trim() == NONE_RUNNING {
            return Ok(Vec::new());
        }
        if !listed.succeeded() {
            return Err(PaneFault::Unavailable(format!("zellij could not list its sessions: {}", why(&listed))));
        }
        let alive = said.lines().map(str::trim).filter(|line| !line.is_empty() && !line.contains("(EXITED"));
        Ok(alive.filter_map(|line| line.split_whitespace().next()).map(str::to_owned).collect())
    }

    async fn forget(&self, pane: &PaneId) {
        for action in ["kill-session", "delete-session"] {
            self.world.processes.run(self.zellij(&[action, pane.as_str()])).await;
        }
        let _ = self.world.files.remove(&self.wrapper_of(pane)).await;
    }
}

impl Terminal for Zellij {
    fn open(&self, spec: PaneSpec) -> BoxFuture<'_, Result<PaneId, PaneFault>> {
        Box::pin(async move {
            let minted = self.world.ids.mint();
            let pane = PaneId::parse(minted.as_str()).map_err(|error| PaneFault::Unavailable(format!("the pane's name {minted} is no id: {error}")))?;
            let Command { program, args, cwd, env, .. } = spec.command;
            let (program, args) = if env.is_empty() {
                (program, args)
            } else {
                let at = self.wrapper_of(&pane);
                let written = self.world.files.write_private(&at, Bytes::from(wrapper(&env)?)).await;
                written.map_err(|error| PaneFault::Unavailable(format!("the pane's environment could not be written: {error}")))?;
                let mut wrapped = vec![at.display().to_string(), program.display().to_string()];
                wrapped.extend(args);
                (PathBuf::from("/bin/sh"), wrapped)
            };
            let layout = layout(&spec.name, &program, &args, &cwd);
            let created = self.world.processes.run(self.zellij(&["--layout-string", &layout, "attach", "--create-background", pane.as_str()])).await;
            if !created.succeeded() {
                self.forget(&pane).await;
                return Err(PaneFault::Unavailable(format!("zellij could not open the pane: {}", why(&created))));
            }
            Ok(pane)
        })
    }

    fn attach(&self, pane: &PaneId) -> BoxFuture<'_, Result<Attach, PaneFault>> {
        let pane = pane.clone();
        Box::pin(async move {
            if !self.running().await?.iter().any(|name| name == pane.as_str()) {
                return Err(PaneFault::Gone(pane));
            }
            pty::attach(&self.env, &pane).map_err(|error| PaneFault::Unavailable(format!("the pane could not be attached: {error}")))
        })
    }

    fn close(&self, pane: &PaneId) -> BoxFuture<'_, Result<(), PaneFault>> {
        let pane = pane.clone();
        Box::pin(async move {
            self.forget(&pane).await;
            match self.running().await?.iter().any(|name| name == pane.as_str()) {
                true => Err(PaneFault::Unavailable(format!("zellij still runs the pane {pane}"))),
                false => Ok(()),
            }
        })
    }
}

#[cfg(test)]
mod tests;
