#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
//! K9's edges into A22 `pairing` and A23 `phone`: what D17's gateway needs from the phone that
//! pairs with it and reads its build. Written from the A22, A23 and D17 cards and the K4 / K9
//! ledgers' step 2 agreements (`pair(w, dial, scan, name)`, `Invitation::of`, `mobile_launch`,
//! `check_version`) before reading A22 or A23.
//!
//! The home is D17's real `Gateway` with access on, its door answering every pipe N2's in-process
//! relay opens, and paired requests reaching D2 served for real on a temp socket. The relay door
//! the invitation names stands in for D17's relay link, which is not built: the gateway lists no
//! line of its own yet, so each test adds the one the fake relay answers to the status it reads.

use std::sync::Arc;
use std::time::Duration;

use serde_json::json;
use tend_app::mobile::{Outdated, mobile_launch};
use tend_app::pairing::{FakeScanner, Invitation, PairRefusal, Paired, pair};
use tend_line::{FakeRelay, Line, LineFault, Request};
use tend_phone::{Daemon, DeviceId, Gateway, SIGNED_OUT};
use tend_serve::{BuildId, Server, Snapshot, Speakers};
use tend_wire::r#gen::host;
use tend_wire::r#gen::types::{Empty, GatewayLine, GatewayLineKind, GatewayStatus, HostReleaseInput};
use tend_wire::next::{LinkState, SessionId};
use tend_world::{Bytes, FakeWorld};
use tokio::sync::watch;
use tokio::task::JoinHandle;

const BUILD: &str = "build-7";
const OTHER: &str = "build-8";
const APP: &str = "a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0";
const DOOR: &str = "wss://relay.test/home";
const NEARER: &str = "wss://lan.test/home";

struct NoSessions;

impl Speakers for NoSessions {
    fn speaker(&self, _: &str) -> Option<SessionId> {
        None
    }
}

/// A home: D2 on a temp socket (its `host.release` answers the person's app only), D17's gateway
/// with access on, and every pipe the relay opens handed to the gateway's door.
struct Home {
    _dir: tempfile::TempDir,
    fake: FakeWorld,
    gateway: Gateway,
    relay: FakeRelay,
    _board: watch::Sender<Snapshot>,
    tasks: Vec<JoinHandle<()>>,
}

impl Drop for Home {
    fn drop(&mut self) {
        self.tasks.iter().for_each(JoinHandle::abort);
    }
}

async fn home() -> Home {
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("daemon.sock");
    let (board, watching) = watch::channel(Snapshot { revision: 1, rows: json!([]) });
    let mut server = Server::new(BuildId::from_static(BUILD), APP.to_owned(), Arc::new(NoSessions));
    server.stream(watching);
    server.handle::<host::Release>(|_: HostReleaseInput| async { Ok(Empty {}) });
    let at = socket.clone();
    let serving = tokio::spawn(async move { server.serve(&at).await.unwrap() });
    while tokio::net::UnixStream::connect(&socket).await.is_err() {
        tokio::task::yield_now().await;
    }
    let fake = FakeWorld::new();
    let state = Arc::new(tend_state::Writer::open(std::path::Path::new("/state"), &fake.world).await.unwrap().0);
    let gateway = Gateway::open(fake.world.clone(), Daemon { socket, app: APP.to_owned() }, 7520, state).await;
    gateway.configure(true).await.unwrap();
    let relay = FakeRelay::default();
    let mut homes = relay.homes();
    let doors = gateway.clone();
    let answering = tokio::spawn(async move {
        use futures::StreamExt;
        while let Some(socket) = homes.next().await {
            let door = doors.clone();
            tokio::spawn(async move { door.door(socket).await });
        }
    });
    Home { _dir: dir, fake, gateway, relay, _board: board, tasks: vec![serving, answering] }
}

/// The status the Mac's dialog reads, with the relay door D17's relay link will list.
fn reachable(mut status: GatewayStatus) -> GatewayStatus {
    status.lines.push(GatewayLine { kind: GatewayLineKind::Relay, url: DOOR.to_owned() });
    status
}

impl Home {
    /// The invitation the Mac draws once the person shows a code.
    fn invitation(&self) -> Invitation {
        Invitation::of(&reachable(self.gateway.show_code())).expect("a home with access on, a code shown and a door offers an invitation")
    }

    /// A phone on its own world scans `text` and pairs as `name`.
    async fn scan(&self, text: String, name: &str) -> Result<Paired, PairRefusal> {
        let phone = FakeWorld::new();
        pair(&phone.world, Arc::new(self.relay.clone()), Arc::new(FakeScanner(Ok(text))), name).await
    }

    async fn paired(&self) -> Paired {
        match self.scan(self.invitation().text(), "Pixel").await {
            Ok(paired) => paired,
            Err(refusal) => panic!("the phone did not pair: {refusal}"),
        }
    }

    /// A line no phone has paired over yet.
    async fn unpaired_line(&self) -> Line {
        let phone = FakeWorld::new();
        let cfg = tend_line::LineConfig {
            doors: vec![DOOR.to_owned()],
            fingerprint: self.gateway.status().fingerprint.unwrap(),
            dial: Arc::new(self.relay.clone()),
            heartbeat: tend_line::Heartbeat::STANDARD,
            deadlines: tend_line::Deadlines::STANDARD,
        };
        Line::open(cfg, &phone.world).await.unwrap()
    }
}

fn release(bearer: Option<&str>) -> Request {
    Request {
        method: "POST".into(),
        path: "/v1/rpc/host.release".into(),
        headers: bearer.map(|bearer| ("authorization".to_owned(), format!("Bearer {bearer}"))).into_iter().collect(),
        body: Some(Bytes::from(json!({ "stationId": "home" }).to_string())),
    }
}

async fn status_of(line: &Line, r: Request) -> Result<u16, LineFault> {
    let mut answer = line.request(r).await?;
    while answer.body.next().await.is_some() {}
    Ok(answer.status)
}

fn refused(result: Result<Paired, PairRefusal>) -> PairRefusal {
    match result {
        Ok(paired) => panic!("the home paired device {}", paired.device),
        Err(refusal) => refusal,
    }
}

// D17 -> A22: what the QR carries.

#[tokio::test]
async fn the_invitation_names_the_homes_doors_in_the_gateways_order_its_fingerprint_and_the_code_shown() {
    let home = home().await;
    let mut status = reachable(home.gateway.show_code());
    status.lines.insert(0, GatewayLine { kind: GatewayLineKind::Lan, url: NEARER.to_owned() });

    let invitation = Invitation::of(&status).unwrap();

    assert_eq!(invitation.doors, vec![NEARER.to_owned(), DOOR.to_owned()]);
    assert_eq!(Some(invitation.fingerprint.clone()), status.fingerprint);
    assert_eq!(invitation.code, status.code.unwrap().code);
    assert_eq!(Invitation::read(&invitation.text()), Some(invitation));
}

#[tokio::test]
async fn a_home_with_access_off_offers_no_invitation_though_a_code_shows() {
    let home = home().await;
    home.gateway.show_code();

    let status = reachable(home.gateway.configure(false).await.unwrap());

    assert!(status.code.is_some());
    assert_eq!(Invitation::of(&status), None);
}

#[tokio::test]
async fn a_home_showing_no_code_offers_no_invitation() {
    let home = home().await;

    assert_eq!(Invitation::of(&reachable(home.gateway.status())), None);
}

#[tokio::test]
async fn a_home_listing_no_door_offers_no_invitation() {
    let home = home().await;

    assert_eq!(Invitation::of(&home.gateway.show_code()), None);
}

// D17 -> A22: pairing over the line the invitation opens.

#[tokio::test]
async fn a_phone_that_scans_the_invitation_pairs_and_the_home_lists_it_connected_under_its_name() {
    let home = home().await;

    let paired = home.paired().await;

    let status = home.gateway.status();
    let listed = status.devices.iter().find(|d| d.id == paired.device).expect("the home lists the device pair handed back");
    assert_eq!(listed.name, "Pixel");
    assert!(listed.connected, "the line pair handed back is the one the home holds");
    assert_eq!(Some(paired.fingerprint.clone()), status.fingerprint);
    assert_eq!(paired.doors, vec![DOOR.to_owned()]);
}

#[tokio::test]
async fn the_credential_pair_hands_back_reaches_the_homes_daemon_as_the_persons_app() {
    let home = home().await;
    let paired = home.paired().await;

    assert_eq!(status_of(&paired.line, release(Some(&paired.credential))).await.unwrap(), 200);
    assert_eq!(status_of(&paired.line, release(None)).await.unwrap(), 401);
}

#[tokio::test]
async fn a_phone_revoked_right_after_pairing_is_signed_out_on_the_line_pair_handed_back_in_the_homes_words() {
    let home = home().await;
    let paired = home.paired().await;

    home.gateway.revoke(&DeviceId::new(paired.device.clone())).await;

    paired.line.state().wait_for(|state| *state == LinkState::SignedOut).await.unwrap();
    let fault = status_of(&paired.line, release(Some(&paired.credential))).await.unwrap_err();
    assert_eq!(fault, LineFault::Refused(SIGNED_OUT.to_owned()));
}

#[tokio::test]
async fn a_wrong_code_is_refused_in_the_homes_own_words() {
    let home = home().await;
    let mut invitation = home.invitation();
    invitation.code = "AAAA-AAAA".to_owned();

    let refusal = refused(home.scan(invitation.text(), "Pixel").await);

    assert_eq!(refusal, PairRefusal::Refused("That is not the code Tend shows.".to_owned()));
    assert_eq!(refusal.to_string(), "That is not the code Tend shows.");
    assert!(home.gateway.status().devices.is_empty());
}

#[tokio::test]
async fn a_code_one_phone_paired_with_is_refused_to_the_next_in_the_homes_words() {
    let home = home().await;
    let invitation = home.invitation();
    home.scan(invitation.text(), "Pixel").await.unwrap();

    let refusal = refused(home.scan(invitation.text(), "iPhone").await);

    assert_eq!(refusal.to_string(), "Tend shows no pairing code now; show one on the Mac.");
    assert_eq!(home.gateway.status().devices.len(), 1);
}

#[tokio::test]
async fn a_code_past_its_time_on_the_homes_clock_is_refused_in_the_homes_words() {
    let home = home().await;
    let invitation = home.invitation();

    home.fake.clock.advance(tend_phone::PAIRING_CODE_TTL + Duration::from_secs(1));

    let refusal = refused(home.scan(invitation.text(), "Pixel").await);
    assert_eq!(refusal, PairRefusal::Refused("Tend shows no pairing code now; show one on the Mac.".to_owned()));
}

#[tokio::test]
async fn a_phone_offering_no_name_is_refused_in_the_homes_words() {
    let home = home().await;

    let refusal = refused(home.scan(home.invitation().text(), "  ").await);

    assert_eq!(refusal, PairRefusal::Refused("A phone pairs with a name.".to_owned()));
}

#[tokio::test]
async fn an_invitation_drawn_before_a_rekey_reaches_no_home_and_is_never_read_as_a_refusal() {
    let home = home().await;
    let stale = home.invitation();

    home.gateway.rekey().await.unwrap();

    let refusal = refused(home.scan(stale.text(), "Pixel").await);
    assert!(matches!(refusal, PairRefusal::Unreachable(_)), "{refusal:?}");
    assert!(home.gateway.status().devices.is_empty());
}

#[tokio::test]
async fn a_text_that_is_not_an_invitation_offers_the_home_nothing_so_the_code_keeps_its_tries() {
    let home = home().await;
    let invitation = home.invitation();

    for _ in 0..tend_phone::PAIRING_CODE_TRIES {
        assert_eq!(refused(home.scan(json!({ "code": invitation.code }).to_string(), "Pixel").await), PairRefusal::NotAnInvitation);
    }

    home.scan(invitation.text(), "Pixel").await.unwrap();
}

// D17 -> A23: the same-version rule reads the home's build over the line.

#[tokio::test]
async fn a_phone_reads_the_homes_build_over_a_line_it_has_not_paired_and_is_refused_on_another_build() {
    let home = home().await;

    let same = mobile_launch(home.unpaired_line().await, BuildId::from_static(BUILD));
    assert_eq!(same.check_version().await, Ok(()));

    let other = mobile_launch(home.unpaired_line().await, BuildId::from_static(OTHER));
    assert_eq!(other.check_version().await, Err(Outdated::Skew { phone: BuildId::from_static(OTHER), home: BuildId::from_static(BUILD) }));
}

#[tokio::test]
async fn a_phone_reads_the_homes_build_on_the_line_it_paired_over() {
    let home = home().await;
    let paired = home.paired().await;

    let launch = mobile_launch(paired.line, BuildId::from_static(BUILD));

    assert_eq!(launch.check_version().await, Ok(()));
}

#[tokio::test]
async fn a_home_that_turned_phone_access_off_is_never_read_as_another_build() {
    let home = home().await;
    let launch = mobile_launch(home.unpaired_line().await, BuildId::from_static(OTHER));

    home.gateway.configure(false).await.unwrap();
    let checked = launch.check_version().await;

    assert!(!matches!(checked, Err(Outdated::Skew { .. })), "{checked:?}");
}

/// The TS phone stands on the outdated screen only for a build skew; a phone the home signed out
/// goes back to pairing, and a line that is down waits on the retry ladder. So the home's sign-out
/// must come back from the version check as the line's fault, never as an `Outdated`.
#[tokio::test]
async fn a_phone_the_home_signed_out_reads_its_sign_out_never_an_outdated_build() {
    let home = home().await;
    let paired = home.paired().await;
    home.gateway.revoke(&DeviceId::new(paired.device.clone())).await;
    paired.line.state().wait_for(|state| *state == LinkState::SignedOut).await.unwrap();

    let checked = mobile_launch(paired.line, BuildId::from_static(BUILD)).check_version().await;

    assert!(!matches!(checked, Err(Outdated::Unread(_))), "{checked:?}");
}

#[test]
fn the_skew_words_say_what_to_do_about_the_two_builds() {
    let words = Outdated::Skew { phone: BuildId::from_static(OTHER), home: BuildId::from_static(BUILD) }.to_string();

    assert!(words.contains("Install the same one on both"), "{words}");
}
