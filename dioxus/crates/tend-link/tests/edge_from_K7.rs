#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K7's edge into C7's byte pipe: what a machine link built on `Pipe` needs from the port, its
//! fake and its contract suite. Written from the cards before reading the implementation.

use std::time::Duration;

use futures::StreamExt;
use futures::future::{Either, select};
use tend_link::{Bytes, Channel, FakePipe, Lane, LinkFault, MachineId, Pipe, contract};
use tend_world::FakeWorld;

fn devbox() -> MachineId {
    MachineId::parse("devbox").unwrap()
}

async fn open(pipe: &FakePipe, lane: Lane) -> Channel {
    pipe.open(&devbox(), lane).await.unwrap()
}

#[tokio::test]
async fn an_echoing_machine_sends_back_every_byte_whole_and_in_order() {
    let pipe = FakePipe::default();
    pipe.echo(&devbox());
    let mut channel = open(&pipe, Lane::Control).await;

    channel.outgoing.send(Bytes::from_static(b"one")).await.unwrap();
    channel.outgoing.send(Bytes::from_static(b"two")).await.unwrap();
    let mut heard = Vec::new();
    while heard.len() < 6 {
        heard.extend_from_slice(&channel.incoming.next().await.unwrap());
    }

    assert_eq!(heard, b"onetwo");
}

#[tokio::test]
async fn a_signed_out_machine_refuses_until_it_is_admitted_again() {
    let pipe = FakePipe::default();
    pipe.echo(&devbox());
    pipe.refuse(&devbox(), LinkFault::SignedOut);

    let refused = pipe.open(&devbox(), Lane::Control).await;
    pipe.admit(&devbox());
    let admitted = pipe.open(&devbox(), Lane::Control).await;

    assert!(matches!(refused, Err(LinkFault::SignedOut)));
    assert!(admitted.is_ok());
}

#[tokio::test]
async fn a_cut_ends_every_channel_and_a_redial_gets_a_working_one() {
    let pipe = FakePipe::default();
    pipe.echo(&devbox());
    let mut control = open(&pipe, Lane::Control).await;
    let mut bulk = open(&pipe, Lane::Bulk).await;

    pipe.cut(&devbox());

    assert!(control.incoming.next().await.is_none());
    assert!(bulk.incoming.next().await.is_none());
    assert_eq!(control.outgoing.send(Bytes::from_static(b"late")).await, Err(LinkFault::Unreachable));
    let mut redial = open(&pipe, Lane::Control).await;
    redial.outgoing.send(Bytes::from_static(b"back")).await.unwrap();
    assert_eq!(redial.incoming.next().await.unwrap(), Bytes::from_static(b"back"));
}

#[tokio::test]
async fn opened_records_each_lane_dialled() {
    let pipe = FakePipe::default();
    pipe.echo(&devbox());
    let _control = open(&pipe, Lane::Control).await;
    let _streams = open(&pipe, Lane::Streams).await;

    assert_eq!(pipe.opened(&devbox()), vec![Lane::Control, Lane::Streams]);
}

#[tokio::test]
async fn the_fake_pipe_passes_the_pipe_contract() {
    let pipe = FakePipe::default();
    pipe.echo(&devbox());
    let world = FakeWorld::new();
    let echo = devbox();
    let suite = Box::pin(contract::pipe(&pipe, &echo, &world.world, async |by| world.clock.advance(by)));
    let clock = Box::pin(async {
        for _ in 0..20 * 60 {
            tokio::task::yield_now().await;
            world.clock.advance(Duration::from_secs(1));
        }
    });

    let finished = select(suite, clock).await;

    assert!(matches!(finished, Either::Left(_)), "the suite did not end within 20 minutes of fake time");
}
