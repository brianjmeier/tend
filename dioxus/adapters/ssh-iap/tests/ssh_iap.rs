#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

use futures::StreamExt;
use tend_link::{Bytes, Lane, LinkFault, MachineId, Output, Pipe, contract};
use tend_ssh_iap::{SshConfig, ends, fault_of, hand_over, pipe};
use tend_world::{Exit, FakeWorld, Script, World};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

fn devbox() -> MachineId {
    MachineId::parse("devbox").unwrap()
}

/// An `ssh` that runs `body` in place of a connection, after logging its arguments to `ssh.log`.
fn ssh(dir: &Path, body: &str) -> SshConfig {
    let program = dir.join("ssh");
    let log = dir.join("ssh.log");
    std::fs::write(&program, format!("#!/bin/sh\nprintf '%s\\n' \"$*\" >> '{}'\n{body}\n", log.display())).unwrap();
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
    SshConfig {
        ssh: program,
        hosts: BTreeMap::from([(devbox(), "devbox-iap".to_owned())]),
        remote: vec!["tend-daemon".into(), "link".into()],
        credential: CREDENTIAL.into(),
    }
}

/// The link's credential in these tests, and the check D10 makes against it.
const CREDENTIAL: &str = "the-links-credential";

fn proves(said: &[u8]) -> bool {
    said == CREDENTIAL.as_bytes()
}

fn ran(dir: &Path) -> Vec<String> {
    std::fs::read_to_string(dir.join("ssh.log")).unwrap_or_default().lines().map(str::to_owned).collect()
}

/// A far end that takes the credential line and echoes everything after it.
const ECHO: &str = "printf 'tend-ready\\n'; read -r _; exec cat";
const SIGNED_OUT: &str = "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing your current auth tokens: Reauthentication failed. cannot prompt during non-interactive execution.";

#[tokio::test(flavor = "multi_thread")]
async fn the_ssh_pipe_passes_the_contract_against_an_echoing_far_end() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    let p = pipe(w.world.clone(), ssh(dir.path(), ECHO));

    contract::pipe(&p, &devbox(), &w.world, async |by| w.clock.advance(by)).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn the_ssh_pipe_runs_the_contracts_script_in_the_machines_shell() {
    let dir = tempfile::tempdir().unwrap();
    let w = World { processes: World::real().processes, ..FakeWorld::new().world };
    let p = pipe(w.clone(), ssh(dir.path(), "exec /bin/sh -s"));

    contract::shell(&p, &devbox(), &w).await;
}

#[tokio::test]
async fn a_script_is_its_own_ssh_with_the_daemons_environment_on_its_input_and_never_with_the_links_credential() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    w.env.set("HOME", "/home/person");
    let cfg = ssh(dir.path(), ECHO);
    w.processes.script(&cfg.ssh, Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() }));
    let p = pipe(w.world.clone(), cfg);
    let script = Bytes::from_static(b"systemctl --user daemon-reload\n");

    p.run(&devbox(), script.clone()).await.unwrap();

    let ran = w.processes.ran();
    assert_eq!(ran.len(), 1);
    let args = ran[0].args.join(" ");
    assert!(args.contains("-o ControlMaster=no -o ControlPath=none"), "{args}");
    assert!(args.ends_with("-- devbox-iap /bin/sh -s"), "{args}");
    assert!(!args.contains(CREDENTIAL), "{args}");
    assert!(ran[0].env.contains(&("HOME".to_owned(), "/home/person".to_owned())), "ssh finds its config and keys from the daemon's environment");
    assert_eq!(ran[0].stdin, script);
}

// traces: P7 not "gcloud error text parsed in core"
#[tokio::test]
async fn a_script_whose_ssh_fails_is_a_fault_and_one_signed_out_of_gcloud_is_signed_out_not_text() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    let cfg = ssh(dir.path(), ECHO);
    let program = cfg.ssh.clone();
    let p = pipe(w.world.clone(), cfg);
    let ended = |exit: Exit, stderr: &str| Script::Ends(Output { exit, stdout: Bytes::new(), stderr: Bytes::from(stderr.to_owned()) });

    for (ssh, fault) in [
        (ended(Exit::Code(255), SIGNED_OUT), LinkFault::SignedOut),
        (ended(Exit::Code(255), "Connection to devbox-iap closed by remote host."), LinkFault::Unreachable),
        (ended(Exit::Signal(9), ""), LinkFault::Unreachable),
        (ended(Exit::NotStarted("no such file".into()), ""), LinkFault::Refused("ssh could not start: no such file".into())),
    ] {
        w.processes.script(&program, ssh);
        assert_eq!(p.run(&devbox(), Bytes::from_static(b"true\n")).await, Err(fault));
    }
}

// traces: P7 not "KI-6: one master for every lane"
#[tokio::test(flavor = "multi_thread")]
async fn every_lane_rides_its_own_ssh_connection_with_no_shared_master() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    let p = pipe(w.world.clone(), ssh(dir.path(), ECHO));

    let mut channels = Vec::new();
    for lane in [Lane::Control, Lane::Streams, Lane::Bulk] {
        channels.push(p.open(&devbox(), lane).await.unwrap());
    }

    let ran = ran(dir.path());
    assert_eq!(ran.len(), 3);
    for (args, lane) in ran.iter().zip(["control", "streams", "bulk"]) {
        assert!(args.contains("-o ControlMaster=no -o ControlPath=none"), "{args}");
        assert!(args.contains("-- devbox-iap "), "{args}");
        assert!(args.ends_with(&format!("'tend-daemon' 'link' '{lane}'")), "{args}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_bulk_upload_nobody_drains_never_holds_up_the_control_channel() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    let p = pipe(w.world.clone(), ssh(dir.path(), ECHO));
    let mut control = p.open(&devbox(), Lane::Control).await.unwrap();
    let mut bulk = p.open(&devbox(), Lane::Bulk).await.unwrap();

    let _uploading = tokio::spawn(async move { bulk.outgoing.send(Bytes::from(vec![b'b'; 4 * 1024 * 1024])).await });
    control.outgoing.send(Bytes::from_static(b"ping\n")).await.unwrap();

    assert_eq!(&control.incoming.next().await.unwrap()[..], b"ping\n");
}

// traces: P7 not "gcloud error text parsed in core"
#[tokio::test(flavor = "multi_thread")]
async fn gcloud_signed_out_is_a_signed_out_fault_not_text() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    let p = pipe(w.world.clone(), ssh(dir.path(), &format!("printf '%s\\n' '{SIGNED_OUT}' >&2; exit 255")));

    assert_eq!(p.open(&devbox(), Lane::Control).await.err(), Some(LinkFault::SignedOut));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_ssh_that_cannot_reach_the_machine_is_unreachable() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    let p = pipe(w.world.clone(), ssh(dir.path(), "printf 'ssh: connect to host devbox port 22: Operation timed out\\n' >&2; exit 255"));

    assert_eq!(p.open(&devbox(), Lane::Control).await.err(), Some(LinkFault::Unreachable));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_far_end_that_is_not_tend_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    let p = pipe(w.world.clone(), ssh(dir.path(), "printf 'Last login: yesterday\\n'; exec cat"));

    assert!(matches!(p.open(&devbox(), Lane::Control).await.err(), Some(LinkFault::Refused(_))));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_with_no_ssh_host_or_one_that_reads_as_an_option_is_refused_without_running_ssh() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    let mut cfg = ssh(dir.path(), ECHO);
    cfg.hosts.insert(MachineId::parse("other").unwrap(), "-oProxyCommand=evil".into());
    let p = pipe(w.world.clone(), cfg);

    assert!(matches!(p.open(&MachineId::parse("nowhere").unwrap(), Lane::Control).await.err(), Some(LinkFault::Refused(_))));
    assert!(matches!(p.open(&MachineId::parse("other").unwrap(), Lane::Control).await.err(), Some(LinkFault::Refused(_))));
    assert!(matches!(p.run(&MachineId::parse("nowhere").unwrap(), Bytes::from_static(b"true\n")).await, Err(LinkFault::Refused(_))));
    assert!(matches!(p.run(&MachineId::parse("other").unwrap(), Bytes::from_static(b"true\n")).await, Err(LinkFault::Refused(_))));
    assert!(ran(dir.path()).is_empty());
    assert!(w.processes.ran().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_far_end_that_stays_silent_is_unreachable_once_the_connect_wait_has_passed() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    let p = pipe(w.world.clone(), ssh(dir.path(), "exec cat"));

    let opening = tokio::spawn(async move { p.open(&devbox(), Lane::Control).await.err() });
    while w.clock.sleeping() == 0 {
        tokio::task::yield_now().await;
    }
    w.clock.advance(tend_ssh_iap::CONNECT);

    assert_eq!(opening.await.unwrap(), Some(LinkFault::Unreachable));
}

#[test]
fn every_way_gcloud_says_sign_in_again_reads_signed_out() {
    let said = [
        SIGNED_OUT.to_owned(),
        "ERROR: (gcloud.compute.ssh) There was a problem refreshing auth tokens for account me@example.com: x".to_owned(),
        "ERROR: (gcloud.auth) You do not currently have an active account selected.".to_owned(),
        "ERROR: (gcloud.compute.start-iap-tunnel) Please run:\n\n  $ gcloud auth login\n\nto complete reauthentication.".to_owned(),
    ];
    for words in said {
        assert_eq!(fault_of(&words), LinkFault::SignedOut, "{words}");
    }
    assert_eq!(fault_of("ERROR: (gcloud.compute.start-iap-tunnel) Error while connecting [4003: 'failed to connect to backend']."), LinkFault::Unreachable);
}

/// The devbox, reached for real: set `TEND_SSH_HOST` to its ssh alias (gcloud signed in).
#[tokio::test(flavor = "multi_thread")]
#[ignore = "manual lane: ssh-iap against the devbox"]
async fn manual_lane_the_ssh_pipe_passes_the_contract_against_the_devbox() {
    let host = std::env::var("TEND_SSH_HOST").expect("TEND_SSH_HOST names the devbox's ssh alias");
    let w = tend_world::World::real();
    let cfg = SshConfig {
        ssh: PathBuf::from("/usr/bin/ssh"),
        hosts: BTreeMap::from([(devbox(), host)]),
        remote: vec!["/bin/sh".into(), "-c".into(), "read -r _; exec cat".into(), "echo".into()],
        credential: "manual-lane".into(),
    };
    let p = pipe(w.clone(), cfg);

    contract::pipe(&p, &devbox(), &w, async |by| w.timers.sleep_until(w.clock.now() + by).await).await;
    contract::shell(&p, &devbox(), &w).await;
}

/// A lane's far end as `hand_over` runs it: the test holds the ssh side of its stdin and stdout.
struct FarEnd {
    stdin: tokio::io::DuplexStream,
    stdout: tokio::io::DuplexStream,
}

async fn hand(at: &Path, lane: Lane) -> FarEnd {
    let (mut stdin, from) = tokio::io::duplex(1024);
    stdin.write_all(format!("{CREDENTIAL}\n").as_bytes()).await.unwrap();
    let (to, stdout) = tokio::io::duplex(1024);
    let at = at.to_owned();
    tokio::spawn(async move { hand_over(&at, lane, from, to).await });
    FarEnd { stdin, stdout }
}

#[tokio::test(flavor = "multi_thread")]
async fn each_lane_handed_over_reaches_the_daemon_as_a_far_end_with_its_lane_both_ways() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let at = dir.path().join("link.sock");
    let mut far_ends = ends(FakeWorld::new().world, &at, proves).unwrap();

    for lane in [Lane::Control, Lane::Streams, Lane::Bulk] {
        let mut far = hand(&at, lane).await;
        let (got, mut channel) = far_ends.next().await.unwrap();
        assert_eq!(got, lane);

        far.stdin.write_all(b"request").await.unwrap();
        assert_eq!(&channel.incoming.next().await.unwrap()[..], b"request");
        channel.outgoing.send(Bytes::from_static(b"answer")).await.unwrap();
        let mut answer = [0u8; 6];
        far.stdout.read_exact(&mut answer).await.unwrap();
        assert_eq!(&answer, b"answer");

        drop(far.stdin);
        assert!(channel.incoming.next().await.is_none(), "the ssh side ending ends the channel");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_connection_that_names_no_lane_never_reaches_the_daemon() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let at = dir.path().join("link.sock");
    let mut far_ends = ends(FakeWorld::new().world, &at, proves).unwrap();

    let mut stranger = tokio::net::UnixStream::connect(&at).await.unwrap();
    stranger.write_all(b"GET / HTTP/1.1\r\n").await.unwrap();
    let _far = hand(&at, Lane::Bulk).await;

    assert_eq!(far_ends.next().await.unwrap().0, Lane::Bulk);
}

#[tokio::test(flavor = "multi_thread")]
async fn ends_replaces_an_earlier_daemons_socket_but_never_another_file() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let at = dir.path().join("link.sock");
    drop(ends(FakeWorld::new().world, &at, proves).unwrap());
    let mut far_ends = ends(FakeWorld::new().world, &at, proves).unwrap();
    let _far = hand(&at, Lane::Control).await;
    assert_eq!(far_ends.next().await.unwrap().0, Lane::Control);

    let file = dir.path().join("notes.txt");
    std::fs::write(&file, "kept").unwrap();
    assert!(ends(FakeWorld::new().world, &file, proves).is_err());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "kept");
}

// traces: P7 keep "The lane socket is created owner-only inside Tend's own owner-only folder"
#[tokio::test(flavor = "multi_thread")]
async fn the_lane_socket_is_owner_only_and_only_inside_an_owner_only_folder() {
    let dir = tempfile::tempdir().unwrap();
    let own = dir.path().join("own");
    let shared = dir.path().join("shared");
    for (folder, mode) in [(&own, 0o700), (&shared, 0o755)] {
        std::fs::create_dir(folder).unwrap();
        std::fs::set_permissions(folder, std::fs::Permissions::from_mode(mode)).unwrap();
    }

    let _far_ends = ends(FakeWorld::new().world, &own.join("link.sock"), proves).unwrap();
    let refused = ends(FakeWorld::new().world, &shared.join("link.sock"), proves).err().unwrap();

    assert_eq!(std::fs::metadata(own.join("link.sock")).unwrap().permissions().mode() & 0o777, 0o600);
    assert_eq!(refused.kind(), std::io::ErrorKind::PermissionDenied);
    assert!(!shared.join("link.sock").exists(), "nothing listens in a folder others can reach");
}

/// Whether the daemon let `client` go: its read ends rather than waits.
async fn dropped(client: &mut tokio::net::UnixStream) -> bool {
    let mut byte = [0u8; 1];
    matches!(client.read(&mut byte).await, Ok(0) | Err(_))
}

// traces: P7 keep "Each connection's lane name is read in its own task, at most the longest lane name plus one byte and within a short deadline; a slow or silent client is dropped and never holds up the next accept."
#[tokio::test(flavor = "multi_thread")]
async fn a_silent_client_holds_up_no_later_lane_and_is_dropped_once_the_name_wait_has_passed() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let at = dir.path().join("link.sock");
    let w = FakeWorld::new();
    let mut far_ends = ends(w.world.clone(), &at, proves).unwrap();
    let mut silent = tokio::net::UnixStream::connect(&at).await.unwrap();
    let mut slow = tokio::net::UnixStream::connect(&at).await.unwrap();
    slow.write_all(b"con").await.unwrap();

    let _far = hand(&at, Lane::Streams).await;
    let first = far_ends.next().await.unwrap().0;
    w.clock.advance(tend_ssh_iap::NAME_WAIT);

    assert_eq!(first, Lane::Streams);
    assert!(dropped(&mut silent).await);
    assert!(dropped(&mut slow).await);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_name_longer_than_any_lane_is_dropped_at_its_bound_without_waiting() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let at = dir.path().join("link.sock");
    let mut far_ends = ends(FakeWorld::new().world, &at, proves).unwrap();
    let mut flood = tokio::net::UnixStream::connect(&at).await.unwrap();
    flood.write_all(&[b'c'; 64]).await.unwrap();

    let _far = hand(&at, Lane::Control).await;

    assert_eq!(far_ends.next().await.unwrap().0, Lane::Control);
    assert!(dropped(&mut flood).await);
}

// traces: P7 keep "`ends` hands out a far end only after the lane's credential check (D10) passes; the lane name alone opens nothing."
#[tokio::test(flavor = "multi_thread")]
async fn a_lane_named_without_the_links_credential_opens_nothing() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let at = dir.path().join("link.sock");
    let w = FakeWorld::new();
    let mut far_ends = ends(w.world.clone(), &at, proves).unwrap();
    let mut wrong = tokio::net::UnixStream::connect(&at).await.unwrap();
    wrong.write_all(b"control\nnot-the-credential\n").await.unwrap();
    let mut named_only = tokio::net::UnixStream::connect(&at).await.unwrap();
    named_only.write_all(b"control\n").await.unwrap();

    let _far = hand(&at, Lane::Bulk).await;
    let first = far_ends.next().await.unwrap().0;
    let wrong_dropped = dropped(&mut wrong).await;
    w.clock.advance(tend_ssh_iap::NAME_WAIT);

    assert_eq!(first, Lane::Bulk, "only the lane that proved the credential arrives");
    assert!(wrong_dropped, "a wrong credential is dropped without waiting");
    assert!(dropped(&mut named_only).await, "a lane name alone is dropped at the deadline");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_credential_longer_than_any_the_link_carries_is_dropped_at_its_bound_without_waiting() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let at = dir.path().join("link.sock");
    let _far_ends = ends(FakeWorld::new().world, &at, |_: &[u8]| true).unwrap();
    let mut flood = tokio::net::UnixStream::connect(&at).await.unwrap();
    flood.write_all(b"control\n").await.unwrap();
    flood.write_all(&vec![b'x'; tend_ssh_iap::CREDENTIAL_MOST + 1]).await.unwrap();

    assert!(dropped(&mut flood).await);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_pipe_sends_the_credential_on_the_lane_and_never_on_sshs_command_line() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    let heard = dir.path().join("heard");
    let body = format!("printf 'tend-ready\\n'; read -r said; printf '%s' \"$said\" > '{}'; exec cat", heard.display());
    let p = pipe(w.world.clone(), ssh(dir.path(), &body));

    let mut control = p.open(&devbox(), Lane::Control).await.unwrap();
    control.outgoing.send(Bytes::from_static(b"ping\n")).await.unwrap();

    assert_eq!(&control.incoming.next().await.unwrap()[..], b"ping\n");
    assert_eq!(std::fs::read_to_string(&heard).unwrap(), CREDENTIAL);
    assert!(ran(dir.path()).iter().all(|args| !args.contains(CREDENTIAL)));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_credential_that_is_not_one_short_line_is_refused_without_running_ssh() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    for credential in ["two\nlines".to_owned(), "x".repeat(tend_ssh_iap::CREDENTIAL_MOST + 1), String::new()] {
        let mut cfg = ssh(dir.path(), ECHO);
        cfg.credential = credential;
        let p = pipe(w.world.clone(), cfg);

        assert!(matches!(p.open(&devbox(), Lane::Control).await.err(), Some(LinkFault::Refused(_))));
    }
    assert!(ran(dir.path()).is_empty());
}

#[test]
fn a_configs_debug_never_shows_the_credential() {
    let dir = tempfile::tempdir().unwrap();
    assert!(!format!("{:?}", ssh(dir.path(), ECHO)).contains(CREDENTIAL));
}

#[tokio::test(flavor = "multi_thread")]
async fn hand_over_with_no_daemon_listening_fails() {
    let dir = tempfile::tempdir().unwrap();
    let (_stdin, from) = tokio::io::duplex(8);
    let (to, _stdout) = tokio::io::duplex(8);
    assert!(hand_over(&dir.path().join("none.sock"), Lane::Control, from, to).await.is_err());
}
