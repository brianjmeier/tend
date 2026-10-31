//! The app's update loop over N3's core: every `CHECK_EVERY` it checks the app's own feed, stages a
//! newer release (signature, digest and version floor are the core's), waits for the daemon to hold
//! idle, and swaps the build in. It returns once a build is swapped in, so the composition root
//! relaunches into it and the new build's daemon takes over through the install handover (D34).

use std::sync::Arc;

use futures::FutureExt;
use futures::future::BoxFuture;
use jiff::tz::TimeZone;
use tend_client::Client;
use tend_update::{CHECK_EVERY, Hold, Release, Staged, SwapOutcome, UpdateCore, UpdateFault};
use tend_wire::next::HoldLine;
use tend_world::{At, Clock, Timers, Version};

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

/// What the loop needs from the app: the daemon's hold, where its line goes, the person's time zone
/// for "trying again at", and the clock it checks by.
pub struct UpdateUi {
    pub hold: Box<dyn Hold>,
    pub show: Box<dyn FnMut(String)>,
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

pub async fn run_updates(core: &UpdateCore, mut ui: UpdateUi) -> UpdateOutcome {
    let mut staged: Option<Staged> = None;
    // A release the core refused for itself (not for a daemon it could not read) is not fetched again.
    let mut refusal: Option<Release> = None;
    loop {
        let next = ui.clock.now() + CHECK_EVERY;
        let retry = local(ui.clock.wall().checked_add(CHECK_EVERY).unwrap_or(At::MAX), &ui.zone);
        if staged.is_none()
            && let Some(release) = core.check().await
            && refusal.as_ref() != Some(&release)
        {
            match core.stage(&release).await {
                Ok(ready) => staged = Some(ready),
                Err(fault) => {
                    if !matches!(fault, UpdateFault::RunningBuild { .. }) {
                        refusal = Some(release);
                    }
                    (ui.show)(refused(&fault, &ui.zone));
                }
            }
        }
        if let Some(ready) = staged.clone() {
            let version = ready.version;
            (ui.show)(format!("Tend {version} is ready and installs once no agent is working."));
            match core.swap(ready, ui.hold.as_ref()).await {
                SwapOutcome::Swapped(version) => {
                    (ui.show)(format!("Tend {version} is installed; restarting into it."));
                    return UpdateOutcome::Relaunch(version);
                }
                SwapOutcome::Held(why) => (ui.show)(format!("Tend {version} waits: {why}. Trying again at {retry}.")),
                SwapOutcome::Failed(why) => {
                    staged = None;
                    (ui.show)(format!("Tend {version} did not install: {why}. The running build stays; trying again at {retry}."));
                }
            }
        }
        ui.timers.sleep_until(next).await;
    }
}
