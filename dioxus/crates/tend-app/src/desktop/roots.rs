//! What every root that fills its boards over a [`Link`] shares, the Mac's and the phone's: the
//! contexts the catalog's entries read, the boards' data, and the window once its templates are read.

use std::path::PathBuf;
use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::{Data, Templates};
use tend_wire::board::Snapshot;
use tend_world::World;

use super::live::{self, Desk, Link};
use crate::catalog::ask::Answers;
use crate::catalog::comments::outbox::Outbox;
use crate::catalog::conversation::composer::{ComposerPorts, Starts, draft_store};
use crate::catalog::conversation::{READ_EVERY, Transcripts};
use crate::catalog::desk::DeskFiles;
use crate::catalog::header::SessionVerbs;
use crate::catalog::logs::Logs;
use crate::catalog::refusals::Refusals;
use crate::catalog::reports::KeptReports;
use crate::catalog::setting::SettingWrites;
use crate::catalog::settings::SettingsReads;
use crate::catalog::settings::accounts::AccountWrites;
use crate::windows::FramedWindow;

/// The window, once the templates its boards open on are read, kept current as they are read again.
#[component]
pub fn Live(templates: Templates, id: crate::windows::WindowId, full_screen: bool, on_title_press: EventHandler<()>) -> Element {
    let mut current = use_context_provider(|| Signal::new(templates.clone()));
    use_effect(use_reactive!(|templates| {
        if *current.peek() != templates {
            current.set(templates);
        }
    }));
    rsx! {
        FramedWindow {
            id,
            full_screen,
            on_title_press: Some(on_title_press),
        }
    }
}

/// Every port the catalog's entries read, each through `link`, with the world's clock and timers and
/// drafts kept under `drafts`.
pub fn provide(link: &Link, world: &World, drafts: PathBuf) {
    let wall = world.clock.clone();
    use_context_provider(move || wall);
    let timers = world.timers.clone();
    use_context_provider(move || timers);
    use_context_provider(jiff::tz::TimeZone::system);
    let ports = (world.clone(), link.clone(), drafts);
    use_context_provider(move || ComposerPorts {
        turns: Rc::new(ports.1.clone()),
        drafts: draft_store(ports.0.files.clone(), ports.2.clone()),
        clock: ports.0.clock.clone(),
        timers: ports.0.timers.clone(),
    });
    let shared = Rc::new(link.clone());
    use_context_provider(|| shared.clone() as Rc<dyn crate::catalog::conversation::attaching::Uploads>);
    use_context_provider(|| shared.clone() as Rc<dyn Transcripts>);
    use_context_provider(|| shared.clone() as Rc<dyn Answers>);
    use_context_provider(|| shared.clone() as Rc<dyn SessionVerbs>);
    use_context_provider(|| shared.clone() as Rc<dyn Starts>);
    use_context_provider(|| shared.clone() as Rc<dyn crate::catalog::press::Actions>);
    use_context_provider(|| shared.clone() as Rc<dyn crate::palette::TendyStarts>);
    use_context_provider(|| shared.clone() as Rc<dyn crate::catalog::new_garden::GardenVerbs>);
    use_context_provider(|| shared.clone() as Rc<dyn SettingsReads>);
    use_context_provider(|| shared.clone() as Rc<dyn AccountWrites>);
    use_context_provider(|| shared.clone() as Rc<dyn Outbox>);
    use_context_provider(|| shared.clone() as Rc<dyn crate::catalog::health::HealthReads>);
    use_context_provider(|| shared.clone() as Rc<dyn crate::catalog::home_foot::FootReads>);
    use_context_provider(|| shared.clone() as Rc<dyn crate::catalog::code_tendy::TendyBoard>);
    use_context_provider(|| shared.clone() as Rc<dyn Refusals>);
    use_context_provider(|| shared.clone() as Rc<dyn Logs>);
    use_context_provider(|| shared.clone() as Rc<dyn KeptReports>);
    use_context_provider(|| shared.clone() as Rc<dyn crate::catalog::settings::machines::MachinePresses>);
    use_context_provider(|| shared.clone() as Rc<dyn crate::presence::Presence>);
    use_context_provider(|| shared.clone() as Rc<dyn crate::capture::CaptureAsks>);
    #[cfg(feature = "desktop")]
    use_context_provider(|| Rc::new(super::camera::WindowCamera { window: dioxus::desktop::window() }) as Rc<dyn crate::capture::Camera>);
    use_context_provider(|| crate::palette::PalettePorts { filters: shared.clone(), reports: shared.clone() });
    use_context_provider(|| Signal::new(crate::palette::SavedFilters::default()));
    use_context_provider(|| shared as Rc<dyn SettingWrites>);
    let desk = Desk { link: link.clone(), clock: world.clock.clone(), timers: world.timers.clone() };
    use_context_provider(|| Rc::new(desk) as Rc<dyn DeskFiles>);
}

/// Reads the templates and the boards' data every [`READ_EVERY`] while the board stream is followed,
/// so a template a Tendy saves reaches the pickers without a restart.
pub async fn read_data(
    world: World,
    link: Link,
    board: Signal<Option<Snapshot>>,
    mut templates: Signal<Option<Templates>>,
    mut data: Signal<Data>,
    mut problems: Signal<Vec<String>>,
) {
    loop {
        let followed = board.peek().clone();
        if let Some(followed) = followed {
            let (served, (read, mut said)) = futures::future::join(live::templates(&link), live::data(&link, &followed)).await;
            match served {
                Ok(served) if templates.peek().as_ref() != Some(&served) => templates.set(Some(served)),
                Ok(_) => {}
                Err(why) => said.push(why),
            }
            if *data.peek() != read {
                data.set(read);
            }
            if *problems.peek() != said {
                problems.set(said);
            }
        }
        world.timers.sleep_until(world.clock.now() + READ_EVERY).await;
    }
}
