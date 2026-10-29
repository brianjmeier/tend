#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

use futures::StreamExt;
use tend_link::{Bytes, Lane, LinkFault, MachineId, Pipe, contract};
use tend_ssh_iap::{SshConfig, fault_of, pipe};
use tend_world::FakeWorld;

fn devbox() -> MachineId {
    MachineId::parse("devbox").unwrap()
}

/// An `ssh` that runs `body` in place of a connection, after logging its arguments to `ssh.log`.
fn ssh(dir: &Path, body: &str) -> SshConfig {
    let program = dir.join("ssh");
    let log = dir.join("ssh.log");
    std::fs::write(&program, format!("#!/bin/sh\nprintf '%s\\n' \"$*\" >> '{}'\n{body}\n", log.display())).unwrap();
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
    SshConfig { ssh: program, hosts: BTreeMap::from([(devbox(), "devbox-iap".to_owned())]), remote: vec!["tend-daemon".into(), "link".into()] }
}

fn ran(dir: &Path) -> Vec<String> {
    std::fs::read_to_string(dir.join("ssh.log")).unwrap_or_default().lines().map(str::to_owned).collect()
}

const ECHO: &str = "printf 'tend-ready\\n'; exec cat";
const SIGNED_OUT: &str = "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing your current auth tokens: Reauthentication failed. cannot prompt during non-interactive execution.";

#[tokio::test(flavor = "multi_thread")]
async fn the_ssh_pipe_passes_the_contract_against_an_echoing_far_end() {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    let p = pipe(w.world.clone(), ssh(dir.path(), ECHO));

    contract::pipe(&p, &devbox(), &w.world, async |by| w.clock.advance(by)).await;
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
    assert!(ran(dir.path()).is_empty());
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
        remote: vec!["/bin/sh".into(), "-c".into(), "exec cat".into(), "echo".into()],
    };
    let p = pipe(w.clone(), cfg);

    contract::pipe(&p, &devbox(), &w, async |by| w.timers.sleep_until(w.clock.now() + by).await).await;
}
