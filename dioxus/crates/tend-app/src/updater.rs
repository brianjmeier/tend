//! The app's update loop over N3's core: every `CHECK_EVERY` it checks the app's own feed and stages
//! a newer release (signature, digest and version floor are the core's). A staged build waits for
//! the person's Install and restart (`05-forms-settings`, This Mac); then the loop waits for the
//! daemon to hold idle and swaps the build in. It returns once a build is swapped in, so the
//! composition root relaunches into it and the new build's daemon takes over through the install
//! handover (D34).

use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::channel::mpsc::UnboundedReceiver;
use futures::future::{BoxFuture, Either, select};
use futures::{FutureExt, StreamExt};
use jiff::tz::TimeZone;
use tend_client::Client;
use tend_update::{CHECK_EVERY, Hold, MinisignKey, Release, Staged, SwapOutcome, UpdateCore, UpdateFault};
use tend_wire::next::HoldLine;
use tend_world::{At, Clock, Command, Files, Install, Timers, Version};

use crate::catalog::settings::updates::{NO_CHANNEL, UpdatesView};
use crate::desktop::daemon::app_client;

/// N3's `Hold` over the daemon's update hold, through the app's client: it waits through the
/// daemon's waiting lines until it says `Held`, and that open hold is what the swap keeps.
pub struct DaemonHold(pub Client);

impl Hold for DaemonHold {
    fn idle(&self) -> BoxFuture<'_, Result<Box<dyn Send>, String>> {
        async move {
            let mut hold = self.0.update_hold().await.map_err(|error| error.to_string())?;
            loop {
                match hold.next().await.map_err(|error| error.to_string())? {
                    Some(HoldLine::Held) => return Ok(Box::new(hold) as Box<dyn Send>),
                    Some(HoldLine::Waiting { .. }) => {}
                    None => return Err("the daemon ended its hold before holding".into()),
                }
            }
        }
        .boxed()
    }
}

/// N3's `Hold` on the daemon serving `install`, over a client made with the app's credential when
/// the hold is taken, so a daemon replaced since launch is the one held.
pub struct AppHold {
    pub install: Install,
    pub files: Arc<dyn Files>,
}

impl Hold for AppHold {
    fn idle(&self) -> BoxFuture<'_, Result<Box<dyn Send>, String>> {
        async move {
            let client =
                app_client(&self.install, &self.install.socket, self.files.as_ref()).await.map_err(|error| format!("the app's key to its daemon: {error}"))?;
            DaemonHold(client).idle().await
        }
        .boxed()
    }
}

/// What R1 resolves for the loop: where the build looks for updates, the bundle it swaps, and the
/// arguments the new build relaunches with.
pub struct Updating {
    pub channel: Channel,
    pub app: PathBuf,
    pub args: Vec<String>,
}

impl Updating {
    /// The loop's inputs for a build with `channel` running the program at `exe`, or the words its
    /// Updates row says instead.
    ///
    /// # Errors
    /// The row's words when the build has no channel, half a channel, or runs outside a bundle.
    pub fn resolve(channel: Result<Option<Channel>, String>, exe: &Path, args: Vec<String>) -> Result<Updating, String> {
        let channel = channel?.ok_or(NO_CHANNEL)?;
        let app = bundle_of(exe).ok_or("This build runs outside an app bundle, so it does not update itself.")?;
        Ok(Updating { channel, app, args })
    }
}

/// Where a build looks for its updates: the feed and the key its releases are signed with, both
/// compiled in by the release tooling (`cargo xtask release`).
pub struct Channel {
    pub feed: String,
    pub key: MinisignKey,
}

impl Channel {
    /// A build with neither has no channel; a build with one half is broken and says so.
    ///
    /// # Errors
    /// When only one half is set, or the key is not a minisign key.
    pub fn of(feed: Option<&str>, key: Option<&str>) -> Result<Option<Channel>, String> {
        match (feed, key) {
            (None, None) => Ok(None),
            (Some(feed), Some(key)) => Ok(Some(Channel { feed: feed.to_owned(), key: MinisignKey::new(key)? })),
            _ => Err("This build names only half of its update channel.".to_owned()),
        }
    }
}

/// The `.app` bundle the program at `exe` runs from, when it runs from one.
pub fn bundle_of(exe: &Path) -> Option<PathBuf> {
    let macos = exe.parent().filter(|dir| dir.file_name().is_some_and(|name| name == "MacOS"))?;
    let contents = macos.parent().filter(|dir| dir.file_name().is_some_and(|name| name == "Contents"))?;
    contents.parent().filter(|app| app.extension().is_some_and(|ext| ext == "app")).map(Path::to_path_buf)
}

/// A shell that waits for the process `pid` (this app) to end, then opens the bundle at `app` as a
/// new instance with `args`: the new build cannot start while this one still holds the install.
pub fn relaunch(app: &Path, pid: u32, args: &[String]) -> Command {
    let script = r#"pid="$1"; app="$2"; shift 2; while kill -0 "$pid" 2>/dev/null; do sleep 0.2; done; exec open -n "$app" --args "$@""#;
    Command::new("/bin/sh", "/").args(["-c", script, "tend-relaunch"]).args([pid.to_string(), app.display().to_string()]).args(args.iter().cloned())
}

/// What the loop needs from the app: the daemon's hold, where its row goes, the person's Install
/// presses, the person's time zone for "trying again at", and the clock it checks by.
pub struct UpdateUi {
    pub hold: Box<dyn Hold>,
    pub show: Box<dyn FnMut(UpdatesView)>,
    pub presses: UnboundedReceiver<()>,
    pub zone: TimeZone,
    pub clock: Arc<dyn Clock>,
    pub timers: Arc<dyn Timers>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UpdateOutcome {
    /// This build is in place; relaunch into it.
    Relaunch(Version),
}

fn local(at: At, zone: &TimeZone) -> String {
    at.to_zoned(zone.clone()).strftime("%H:%M").to_string()
}

fn refused(fault: &UpdateFault, zone: &TimeZone) -> String {
    match fault {
        UpdateFault::RunningBuild { why, retry_at } => {
            format!("Could not prepare the update: {why}. Trying again at {}.", local(*retry_at, zone))
        }
        other => other.to_string(),
    }
}

fn said(line: String) -> UpdatesView {
    UpdatesView { line, ready: false, current: None }
}

/// The row as last shown, so a check that changes nothing says nothing.
struct Row {
    show: Box<dyn FnMut(UpdatesView)>,
    last: Option<UpdatesView>,
}

impl Row {
    fn show(&mut self, view: UpdatesView) {
        if self.last.as_ref() != Some(&view) {
            (self.show)(view.clone());
            self.last = Some(view);
        }
    }
}

pub async fn run_updates(core: &UpdateCore, ui: UpdateUi) -> UpdateOutcome {
    let UpdateUi { hold, show, mut presses, zone, clock, timers } = ui;
    let mut row = Row { show, last: None };
    let mut staged: Option<Staged> = None;
    let mut pressed = false;
    // A release the core refused for itself (not for a daemon it could not read) is not fetched again.
    let mut refusal: Option<Release> = None;
    loop {
        let next = clock.now() + CHECK_EVERY;
        let retry = local(clock.wall().checked_add(CHECK_EVERY).unwrap_or(At::MAX), &zone);
        if staged.is_none() {
            match core.check().await {
                Ok(Some(release)) if refusal.as_ref() != Some(&release) => match core.stage(&release).await {
                    Ok(ready) => {
                        while presses.try_recv().is_ok() {}
                        row.show(UpdatesView { line: format!("{} is ready. You're on {}.", ready.version, core.running()), ready: true, current: None });
                        staged = Some(ready);
                    }
                    Err(fault) => {
                        if !matches!(fault, UpdateFault::RunningBuild { .. }) {
                            refusal = Some(release);
                        }
                        row.show(said(refused(&fault, &zone)));
                    }
                },
                Ok(Some(_)) => {}
                Err(why) => row.show(said(format!("{why} Trying again at {retry}."))),
                Ok(None) => row.show(UpdatesView { line: "Tend is up to date.".into(), ready: false, current: Some(core.running().to_string()) }),
            }
        }
        if let Some(ready) = staged.clone()
            && (pressed || pressed_before(&mut presses, timers.sleep_until(next)).await)
        {
            pressed = true;
            let version = ready.version;
            row.show(said(format!("{version} installs once no agent is working.")));
            match core.swap(ready, hold.as_ref()).await {
                SwapOutcome::Swapped(version) => {
                    row.show(said(format!("{version} is installed; restarting into it.")));
                    return UpdateOutcome::Relaunch(version);
                }
                SwapOutcome::Held(why) => row.show(said(format!("{version} waits: {why}. Trying again at {retry}."))),
                SwapOutcome::Failed(why) => {
                    (staged, pressed) = (None, false);
                    row.show(said(format!("{version} did not install: {why}. The running build stays; trying again at {retry}.")));
                }
            }
        }
        timers.sleep_until(next).await;
    }
}

/// Whether the person presses Install before `check` (the next check) comes.
async fn pressed_before(presses: &mut UnboundedReceiver<()>, check: BoxFuture<'_, ()>) -> bool {
    match select(presses.next(), check).await {
        Either::Left((press, _)) => press.is_some(),
        Either::Right(((), _)) => false,
    }
}
