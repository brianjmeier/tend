//! K9's edge onto P7: D10's `Link` opens lanes through `pipe`, and D10's `serve` answers the
//! `FarEnds` that `ends` delivers on the machine reached. What D10 relies on: a lane opened by the
//! pipe arrives at `ends` as that lane; bytes cross both ways; a far end whose connection drops ends
//! its incoming, and a far end D10 lets go of ends the command that handed it over (so the ssh, and
//! the home's channel, end too); gcloud's sign-in phrasing is `SignedOut`, never text upstream.
//! The lane socket is the far machine's door into its daemon: owner-only, in an owner-only folder,
//! and a client that does not name its lane promptly is dropped. `ends` runs on a fake world: its
//! only clock is the name deadline, which the tests move by hand.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::time::Duration;

use futures::StreamExt;
use tend_link::{Channel, Lane, LinkFault, MachineId, Pipe};
use tend_ssh_iap::{SshConfig, ends, fault_of, hand_over, pipe};
use tend_world::{Bytes, FakeWorld, World};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixStream;

/// An `ssh` that runs the far end's command here, as the far machine's login shell would.
const LOCAL_SSH: &str = r#"#!/bin/sh
while [ $# -gt 0 ]; do
  case "$1" in
    -o|-p|-i|-l|-F|-J|-W) shift 2 ;;
    -*) shift ;;
    *) break ;;
  esac
done
shift
exec /bin/sh -c "$*"
"#;

fn script(dir: &Path, name: &str, body: &str) -> std::path::PathBuf {
    let at = dir.join(name);
    std::fs::write(&at, body).unwrap();
    std::fs::set_permissions(&at, std::fs::Permissions::from_mode(0o755)).unwrap();
    at
}

fn devbox() -> MachineId {
    MachineId::parse("devbox").unwrap()
}

/// The link's credential, the line the near end sends first on every lane, and D10's check of it.
const CREDENTIAL: &str = "the-links-credential";
const PROOF: &[u8] = b"the-links-credential\n";

fn proves(said: &[u8]) -> bool {
    said == CREDENTIAL.as_bytes()
}

async fn read_exactly(channel: &mut Channel, len: usize) -> Vec<u8> {
    let mut got = Vec::new();
    while got.len() < len {
        let Some(bytes) = channel.incoming.next().await else { break };
        got.extend_from_slice(&bytes);
    }
    got
}

#[tokio::test(flavor = "multi_thread")]
async fn a_lane_the_pipe_opens_arrives_at_the_far_ends_as_that_lane_and_carries_bytes_both_ways() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let at = dir.path().join("link.sock");
    let mut far = ends(FakeWorld::new().world, &at, proves).unwrap();
    let ssh = script(dir.path(), "ssh", LOCAL_SSH);
    // The far end's command names its lane on the socket `ends` listens on, as R2's
    // `tend-daemon link <lane>` does through `hand_over`; the pipe appends the lane's name.
    let remote = vec!["/bin/sh".to_owned(), "-c".to_owned(), format!("{{ printf '%s\\n' \"$0\"; exec cat; }} | exec nc -U {}", at.display())];
    let p = pipe(World::real(), SshConfig { ssh, hosts: BTreeMap::from([(devbox(), "devbox.test".to_owned())]), remote, credential: CREDENTIAL.to_owned() });

    for lane in [Lane::Control, Lane::Streams, Lane::Bulk] {
        let mut home = p.open(&devbox(), lane).await.unwrap();
        let (arrived, mut there) = far.next().await.unwrap();
        home.outgoing.send(Bytes::from_static(b"ping")).await.unwrap();
        let heard_there = read_exactly(&mut there, 4).await;
        there.outgoing.send(Bytes::from_static(b"pong")).await.unwrap();
        let heard_home = read_exactly(&mut home, 4).await;

        assert_eq!(arrived, lane);
        assert_eq!(heard_there, b"ping");
        assert_eq!(heard_home, b"pong");
    }
}

#[tokio::test]
async fn a_far_end_whose_connection_drops_ends_its_incoming_for_d10s_serve() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let at = dir.path().join("link.sock");
    let mut far = ends(FakeWorld::new().world, &at, proves).unwrap();
    let (mut ssh_in, from) = tokio::io::duplex(64);
    ssh_in.write_all(PROOF).await.unwrap();
    let (to, _ssh_out) = tokio::io::duplex(64);
    let handing = tokio::spawn({
        let at = at.clone();
        async move { hand_over(&at, Lane::Control, from, to).await }
    });
    let (lane, mut there) = far.next().await.unwrap();
    ssh_in.write_all(b"last").await.unwrap();
    drop(ssh_in);

    let heard = read_exactly(&mut there, 4).await;
    let after = there.incoming.next().await;

    assert_eq!(lane, Lane::Control);
    assert_eq!(heard, b"last");
    assert!(after.is_none(), "the far end's incoming went on after its connection dropped");
    drop(there);
    let _ = handing.await.unwrap();
}

#[tokio::test]
async fn a_far_end_d10_lets_go_of_ends_the_command_that_handed_it_over() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let at = dir.path().join("link.sock");
    let mut far = ends(FakeWorld::new().world, &at, proves).unwrap();
    let (mut ssh_in, from) = tokio::io::duplex(64);
    ssh_in.write_all(PROOF).await.unwrap();
    let (to, mut ssh_out) = tokio::io::duplex(64);
    let handing = tokio::spawn({
        let at = at.clone();
        async move { hand_over(&at, Lane::Streams, from, to).await }
    });
    let (_, mut there) = far.next().await.unwrap();
    there.outgoing.send(Bytes::from_static(b"bye")).await.unwrap();

    drop(there);
    let mut out = Vec::new();
    ssh_out.read_to_end(&mut out).await.unwrap();
    let handed = handing.await.unwrap();

    assert_eq!(out, b"bye");
    assert!(handed.is_ok(), "hand_over failed once the daemon let go: {handed:?}");
}

#[test]
fn every_way_gcloud_says_it_needs_a_sign_in_is_signed_out_for_d10() {
    // The phrasings today's daemon reads as "sign in again" (machine-ssh.ts GCLOUD_NEEDS_SIGN_IN).
    let phrasings = [
        "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing your current auth tokens: Reauthentication failed.\n",
        "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing auth tokens for account brian@example.com: invalid_grant\n",
        "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem reauthenticating while refreshing your current auth tokens: x\n",
        "ERROR: (gcloud.compute.start-iap-tunnel) You do not currently have an active account selected.\n",
        "ERROR: (gcloud.compute.start-iap-tunnel) Please run:\n\n  $ gcloud auth login\n\nto complete reauthentication.\n",
    ];

    for stderr in phrasings {
        assert_eq!(fault_of(stderr), LinkFault::SignedOut, "{stderr}");
    }
    assert_eq!(fault_of("ssh: connect to host devbox port 22: Connection refused\n"), LinkFault::Unreachable);
}

#[tokio::test]
async fn a_machine_with_no_host_is_refused_without_reaching_anything() {
    let dir = tempfile::tempdir().unwrap();
    let ssh = script(dir.path(), "ssh", "#!/bin/sh\nexit 255\n");
    let p = pipe(
        World::real(),
        SshConfig { ssh, hosts: BTreeMap::new(), remote: vec!["tend-daemon".to_owned(), "link".to_owned()], credential: CREDENTIAL.to_owned() },
    );

    let opened = p.open(&devbox(), Lane::Control).await;

    assert!(matches!(opened, Err(LinkFault::Refused(_))), "{:?}", opened.err());
}

#[tokio::test]
async fn a_silent_stranger_on_the_socket_does_not_hold_up_the_lanes_that_connect_after_it() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let at = dir.path().join("link.sock");
    let mut far = ends(FakeWorld::new().world, &at, proves).unwrap();
    let _stranger = tokio::net::UnixStream::connect(&at).await.unwrap();
    let (mut ssh_in, from) = tokio::io::duplex(64);
    ssh_in.write_all(PROOF).await.unwrap();
    let (to, _ssh_out) = tokio::io::duplex(64);
    let _handing = tokio::spawn({
        let at = at.clone();
        async move { hand_over(&at, Lane::Control, from, to).await }
    });

    let (lane, _there) = far.next().await.unwrap();

    assert_eq!(lane, Lane::Control);
}

fn owner_only_folder() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    dir
}

/// Whether the far end has closed `client`, given its tasks a bounded number of turns (no wall
/// clock: a client still open after them was not dropped).
async fn dropped(client: &UnixStream) -> bool {
    let mut buf = [0u8; 16];
    for _ in 0..10_000 {
        match client.try_read(&mut buf) {
            Ok(0) => return true,
            Ok(_) => panic!("the far end wrote to a client that named no lane"),
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => tokio::task::yield_now().await,
            Err(_) => return true,
        }
    }
    false
}

#[tokio::test]
async fn the_lane_socket_is_refused_in_a_folder_others_can_open_and_nothing_is_bound() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
    let at = dir.path().join("link.sock");

    let refused = ends(FakeWorld::new().world, &at, proves);

    assert!(refused.is_err(), "a lane socket was bound in a folder others can open");
    assert!(!at.exists(), "a refused lane socket was left on disk");
}

#[tokio::test]
async fn the_lane_socket_others_cannot_open() {
    let dir = owner_only_folder();
    let at = dir.path().join("link.sock");

    let _far = ends(FakeWorld::new().world, &at, proves).unwrap();
    let mode = std::fs::metadata(&at).unwrap().permissions().mode();

    assert_eq!(mode & 0o077, 0, "the lane socket is open to others: {mode:o}");
}

#[tokio::test]
async fn a_client_that_never_names_its_lane_is_dropped_at_the_name_deadline() {
    let w = FakeWorld::new();
    let dir = owner_only_folder();
    let at = dir.path().join("link.sock");
    let _far = ends(w.world.clone(), &at, proves).unwrap();
    let silent = UnixStream::connect(&at).await.unwrap();
    let mut turns = 0;
    while w.clock.sleeping() == 0 {
        assert!(turns < 10_000, "no name deadline was set on the world's timers");
        turns += 1;
        tokio::task::yield_now().await;
    }
    let before = dropped(&silent).await;

    w.clock.advance(Duration::from_secs(60));

    assert!(!before, "a client was dropped before its name deadline");
    assert!(dropped(&silent).await, "a client that named no lane was kept past its deadline");
}

#[tokio::test]
async fn a_client_that_sends_more_than_a_lane_name_is_dropped_without_waiting_for_the_deadline() {
    let dir = owner_only_folder();
    let at = dir.path().join("link.sock");
    let _far = ends(FakeWorld::new().world, &at, proves).unwrap();
    let mut stranger = UnixStream::connect(&at).await.unwrap();

    stranger.write_all(b"controlcontrolcontrolcontrol").await.unwrap();

    assert!(dropped(&stranger).await, "a client sending past the longest lane name was kept");
}
