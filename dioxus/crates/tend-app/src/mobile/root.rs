//! R1 on the phone: the door until it pairs, then the home's boards over the sealed line, the same
//! window a Mac draws at a phone's width.

use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use dioxus::prelude::*;
use tend_client::Client;
use tend_line::{Bridge, Deadlines, Heartbeat, Line, LineConfig, LineFault, WebSocketDial, bridge};
use tend_view::{Data, Templates};
use tend_wire::board::Snapshot;
use tend_wire::next::LinkState;
use tend_wire::stream::BuildId;
use tend_world::World;

use super::door::{PairingDoor, PhoneOutdated};
use super::kept::{self, Kept};
use super::{LaunchConfig, Outdated, mobile_launch};
use crate::desktop::live::Link;
use crate::desktop::roots::{Live, provide, read_data};
use crate::pairing::{PairRefusal, Viewfinder, pair_with, use_camera_scanner};
use crate::sheet::{FOLLOW_THE_SYSTEM, Sheet};
use crate::windows::{Layout, WindowId, use_system_back};

const RECONNECT_AFTER: Duration = Duration::from_secs(1);
const FIRST_WINDOW: WindowId = WindowId(0);
/// The line's socket, relative to the app's folder (`main` stands there): a simulator's full path
/// outgrows what a Unix socket's address holds.
const LINE_SOCKET: &str = "line.sock";

/// What a phone the home has signed out reads at its door.
const SIGNED_OUT: &str = "Tend on your Mac signed this phone out. Scan its QR to pair again.";

/// The daemon build this app holds its home to, spelled as the home spells its own.
pub const BUILD: &str = concat!("tend-daemon-", env!("CARGO_PKG_VERSION"));

/// A code to read in place of the camera, for a simulator, which has none.
pub const SCANNED_ENV: &str = "TEND_PHONE_SCANNED";

/// The folder the system gives this app.
///
/// # Errors
/// The system named none.
pub fn app_folder() -> Result<PathBuf, String> {
    if cfg!(target_os = "android") {
        return Ok(PathBuf::from("/data/data/dev.tend/files"));
    }
    std::env::var_os("HOME").map(|home| PathBuf::from(home).join("Documents")).ok_or_else(|| "HOME is not set".to_owned())
}

/// What the Mac lists this phone as.
/// shortcut: the kind of phone, until a native seam reads the name the person gave it.
#[must_use]
pub fn device_name() -> String {
    (if cfg!(target_os = "android") { "Android phone" } else { "iPhone" }).to_owned()
}

/// The page: the system's own edit menu on a long press, which a release build of Dioxus would turn
/// off, and a page as wide as the phone. On an iPhone the back gesture walks the page's history.
#[must_use]
pub fn config() -> dioxus::mobile::Config {
    dioxus::mobile::Config::new()
        .with_disable_context_menu(false)
        .with_custom_head(r#"<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">"#.to_owned())
}

/// Lets the system's swipe from the screen's edge walk the page's history, as `use_system_back` keeps it.
fn allow_back_gesture() {
    #[cfg(target_os = "ios")]
    {
        use dioxus::mobile::wry::WebViewExtIOS;
        let webview = dioxus::mobile::window().webview.webview();
        // SAFETY: on the main thread, where the page's hooks run, on the webview the window holds.
        unsafe { webview.setAllowsBackForwardNavigationGestures(true) };
    }
}

/// What `main` resolves for the phone: its folder, its build, the name it pairs under, and a code it
/// reads in place of the camera, for a simulator, which has none.
#[derive(Clone)]
pub struct Phone {
    pub folder: PathBuf,
    pub build: BuildId,
    pub name: String,
    pub scanned: Option<String>,
}

#[derive(Clone, PartialEq)]
enum Phase {
    Checking,
    Unpaired { refusal: Option<String> },
    Paired(Kept),
    Outdated(String),
}

/// The phone's root: which screen a phone in this state has.
#[component]
pub fn App() -> Element {
    let world = use_context::<World>();
    let phone = use_context::<Phone>();
    use_hook(|| document::eval(FOLLOW_THE_SYSTEM));
    use_hook(allow_back_gesture);
    let mut phase = use_signal(|| Phase::Checking);
    use_future(move || {
        let (world, folder) = (world.clone(), phone.folder.clone());
        async move {
            phase.set(match kept::read(world.files.as_ref(), &folder).await {
                Some(kept) => Phase::Paired(kept),
                None => Phase::Unpaired { refusal: None },
            });
        }
    });
    rsx! {
        Sheet {}
        match phase() {
            Phase::Checking => rsx! { p { role: "status", "data-reading": "", "Opening…" } },
            Phase::Unpaired { refusal } => rsx! { Door { refusal, phase } },
            Phase::Paired(kept) => rsx! { Home { kept, phase } },
            Phase::Outdated(sentence) => rsx! { PhoneOutdated { sentence } },
        }
    }
}

/// The door: a press opens the camera, the camera's read opens the line and pairs over it, and what
/// the home minted is kept before the first board.
#[component]
fn Door(refusal: Option<String>, phase: Signal<Phase>) -> Element {
    let world = use_context::<World>();
    let phone = use_context::<Phone>();
    let camera = use_camera_scanner();
    let mut scanning = use_signal(|| false);
    let mut busy = use_signal(|| None::<String>);
    let refusal_is_none = refusal.is_none();
    let mut refused = use_signal(|| refusal);
    let mut running = use_signal(|| None::<dioxus::core::Task>);
    let reads_given = phone.scanned.is_some() && refusal_is_none;
    let on_scan = use_callback(move |()| {
        let (world, phone, camera) = (world.clone(), phone.clone(), camera.clone());
        refused.set(None);
        scanning.set(true);
        running.set(Some(spawn(async move {
            let read = match phone.scanned.clone() {
                Some(text) => Ok(text),
                None => camera.scan().await,
            };
            scanning.set(false);
            busy.set(Some("Reaching your Mac…".to_owned()));
            let answer = match &read {
                Ok(text) => pair_with(&world, Arc::new(WebSocketDial), text, &phone.name).await,
                Err(why) => Err(PairRefusal::NotScanned(why.clone())),
            };
            busy.set(None);
            match answer {
                Ok(paired) => {
                    let new = Kept { doors: paired.doors, fingerprint: paired.fingerprint, device: paired.device, credential: paired.credential };
                    match kept::keep(world.files.as_ref(), &phone.folder, &new).await {
                        Ok(()) => phase.set(Phase::Paired(new)),
                        Err(error) => refused.set(Some(format!("This phone could not keep the pairing: {error}"))),
                    }
                }
                Err(why) => refused.set(Some(why.to_string())),
            }
        })));
    });
    // A simulator has no camera to press for.
    use_hook(|| {
        if reads_given {
            on_scan.call(());
        }
    });
    rsx! {
        PairingDoor {
            refusal: refused(),
            busy: busy(),
            scanning: scanning(),
            on_scan: move |()| on_scan.call(()),
            on_cancel: move |()| {
                if let Some(task) = running.take() {
                    task.cancel();
                }
                scanning.set(false);
                busy.set(None);
            },
            camera: rsx! { Viewfinder {} },
        }
    }
}

/// A line to the home, its build checked, and served on the app's own socket for its client.
struct Reached {
    config: LaunchConfig,
    client: Client,
    _bridge: Bridge,
}

/// Why a paired phone has no board now.
enum Unreached {
    SignedOut,
    Outdated(String),
    Away(String),
}

impl From<LineFault> for Unreached {
    fn from(fault: LineFault) -> Unreached {
        match fault {
            LineFault::Refused(_) => Unreached::SignedOut,
            other => Unreached::Away(other.to_string()),
        }
    }
}

async fn reach(kept: &Kept, world: &World, build: BuildId) -> Result<Reached, Unreached> {
    let cfg = LineConfig {
        doors: kept.doors.clone(),
        fingerprint: kept.fingerprint.clone(),
        dial: Arc::new(WebSocketDial),
        heartbeat: Heartbeat::STANDARD,
        deadlines: Deadlines::STANDARD,
    };
    let config = mobile_launch(Line::open(cfg, world).await?, build);
    match config.check_version().await {
        Ok(()) => {}
        Err(Outdated::Line(fault)) => return Err(fault.into()),
        Err(outdated) => return Err(Unreached::Outdated(outdated.to_string())),
    }
    let bridged = bridge(config.line.clone(), LINE_SOCKET.as_ref()).map_err(|error| Unreached::Away(error.to_string()))?;
    let client = Client::for_app(LINE_SOCKET, &kept.credential).map_err(|error| Unreached::Away(error.to_string()))?;
    Ok(Reached { config, client, _bridge: bridged })
}

/// A phone's board: the last garden stays under a line saying the Mac is away, and only the home's
/// own signing out or another build ends it.
#[component]
fn Home(kept: Kept, phase: Signal<Phase>) -> Element {
    let world = use_context::<World>();
    let phone = use_context::<Phone>();
    let link = use_hook(Link::default);
    let away = use_signal(|| false);
    let problems = use_signal(Vec::<String>::new);
    let board = use_signal(|| None::<Snapshot>);
    let templates = use_signal(|| None::<Templates>);
    let data = use_context_provider(|| Signal::new(Data::default()));
    use_context_provider(|| Rc::new(Unnoticed) as Rc<dyn crate::catalog::ask_notices::AskNotifier>);
    provide(&link, &world, phone.folder.join("drafts"));
    let layout = use_context_provider(|| Signal::new(Layout::default()));
    use_system_back(layout, FIRST_WINDOW);
    let (held, holding) = (world.clone(), link.clone());
    use_future(move || hold_home(kept.clone(), held.clone(), phone.clone(), holding.clone(), away, board, phase));
    let (read, reading) = (world.clone(), link.clone());
    use_future(move || read_data(read.clone(), reading.clone(), board, templates, data, problems));
    rsx! {
        if away() {
            p { role: "alert", "data-daemon-line": "", "data-phone-away": "",
                b { "Mac unreachable" }
                " Reconnecting."
            }
        }
        if !away() {
            for why in problems() {
                p { role: "alert", "data-problem": "", "{why}" }
            }
        }
        match templates() {
            Some(templates) => rsx! { Live { templates, id: FIRST_WINDOW } },
            None => rsx! { p { role: "status", "data-reading": "", "Reaching your Mac…" } },
        }
    }
}

/// A phone asks its asks from the board, so nothing is noticed apart from it.
/// shortcut: no system notification on the phone, until signing brings it a push.
struct Unnoticed;

impl crate::catalog::ask_notices::AskNotifier for Unnoticed {
    fn focused(&self) -> bool {
        true
    }

    fn notify(&self, _title: &str, _body: &str) {}
}

/// Holds the home for the app's life, one reach at a time.
async fn hold_home(kept: Kept, world: World, phone: Phone, link: Link, mut away: Signal<bool>, mut board: Signal<Option<Snapshot>>, mut phase: Signal<Phase>) {
    loop {
        let why = match reach(&kept, &world, phone.build.clone()).await {
            Ok(reached) => follow(reached, &link, &mut away, &mut board).await,
            Err(unreached) => unreached,
        };
        match why {
            Unreached::SignedOut => {
                if let Err(error) = kept::forget(world.files.as_ref(), &phone.folder).await {
                    tracing::warn!(%error, "a signed-out phone's pairing was not forgotten");
                }
                return phase.set(Phase::Unpaired { refusal: Some(SIGNED_OUT.to_owned()) });
            }
            Unreached::Outdated(sentence) => return phase.set(Phase::Outdated(sentence)),
            Unreached::Away(why) => {
                tracing::info!(why, "this phone has no line to its home");
                away.set(true);
            }
        }
        world.timers.sleep_until(world.clock.now() + RECONNECT_AFTER).await;
    }
}

/// Follows the board until its stream ends, and says why it did.
async fn follow(reached: Reached, link: &Link, away: &mut Signal<bool>, board: &mut Signal<Option<Snapshot>>) -> Unreached {
    let Reached { config, client, _bridge } = reached;
    let ended = async {
        let mut stream = client.board().await.map_err(|error| error.to_string())?;
        stream.next().await.map_err(|error| error.to_string())?;
        away.set(false);
        board.set(stream.latest().cloned());
        link.hold(Some(client));
        loop {
            match stream.next().await {
                Ok(Some(latest)) => board.set(Some(latest.clone())),
                Ok(None) => return Err("Tend at home closed its board.".to_owned()),
                Err(error) => return Err(error.to_string()),
            }
        }
    }
    .await;
    // Nothing is read while the line is down, so the last garden stands as it was.
    board.set(None);
    link.hold(None);
    let why: Result<(), String> = ended;
    if *config.line.state().borrow() == LinkState::SignedOut { Unreached::SignedOut } else { Unreached::Away(why.err().unwrap_or_default()) }
}
