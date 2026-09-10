//! An in-process home for the native line — a WebSocket pipe door on
//! loopback speaking the home's half of the seal — that can be told to
//! fail the way a relay or a home fails in the field (Zed's
//! `transport/mock.rs` pattern): drop every socket and refuse the next
//! dial, take a request and never answer its head, answer the head and
//! then fall silent, accept the socket and never say welcome, or move to
//! another address. Nothing of the line is re-implemented here: the real
//! `SealedLine`, `LineKeeper` and their deadlines are what the tests drive.

#![allow(clippy::unwrap_used, clippy::expect_used, reason = "test support reports by panicking")]

use std::net::SocketAddr;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::tungstenite::Message;

use tend_native::connection::seal::{decode_plain, encode_control, HomeSeal, Plain};

/// How the door answers a request.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Behaviour {
    /// A head, one chunk naming the path, and the end.
    Answer,
    /// The request is taken and its head never comes.
    StallHead,
    /// The head and a first chunk come; then silence, the answer never ended.
    StallBody,
    /// The socket is accepted, the hello read, and no welcome is ever sent.
    DropHello,
}

enum Command {
    /// Drop the socket without a close frame: the carrier went away.
    Drop,
    /// Stop reading and answering — pings included — with the socket open:
    /// a home paused, or a phone roamed onto a route that swallows everything.
    Pause,
}

struct Counters {
    hellos: AtomicU32,
    requests: AtomicU32,
    aborts: AtomicU32,
}

struct Shared {
    home: HomeSeal,
    behaviour: Mutex<Behaviour>,
    sockets: Mutex<Vec<mpsc::UnboundedSender<Command>>>,
    counters: Counters,
}

pub struct MockDoor {
    shared: Arc<Shared>,
    address: SocketAddr,
    /// The address the door moves to on `change_address`; bound from the
    /// start so a keeper can be given both doors, nearest first.
    next: Option<(TcpListener, SocketAddr)>,
    stop: Option<oneshot::Sender<()>>,
}

impl MockDoor {
    pub async fn start() -> MockDoor {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let next_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let next_address = next_listener.local_addr().unwrap();
        let shared = Arc::new(Shared {
            home: HomeSeal::new(),
            behaviour: Mutex::new(Behaviour::Answer),
            sockets: Mutex::new(Vec::new()),
            counters: Counters { hellos: AtomicU32::new(0), requests: AtomicU32::new(0), aborts: AtomicU32::new(0) },
        });
        let stop = serve(listener, shared.clone());
        MockDoor { shared, address, next: Some((next_listener, next_address)), stop: Some(stop) }
    }

    pub fn fingerprint(&self) -> String {
        self.shared.home.fingerprint()
    }

    pub fn url(&self) -> String {
        format!("ws://{}/pipe", self.address)
    }

    /// Where the door will be after `change_address`.
    pub fn next_url(&self) -> String {
        let (_, address) = self.next.as_ref().expect("the door has already moved");
        format!("ws://{}/pipe", address)
    }

    pub fn behave(&self, behaviour: Behaviour) {
        *self.shared.behaviour.lock().unwrap() = behaviour;
    }

    pub fn hellos(&self) -> u32 {
        self.shared.counters.hellos.load(Ordering::SeqCst)
    }

    pub fn requests(&self) -> u32 {
        self.shared.counters.requests.load(Ordering::SeqCst)
    }

    pub fn aborts(&self) -> u32 {
        self.shared.counters.aborts.load(Ordering::SeqCst)
    }

    /// Every socket goes without a close frame, and the door stops
    /// listening: the next dial is refused until `restore`.
    pub fn simulate_disconnect(&mut self) {
        if let Some(stop) = self.stop.take() {
            #[allow(clippy::let_underscore_must_use, reason = "the listener may already be gone")]
            let _ = stop.send(());
        }
        self.drop_sockets();
    }

    /// Listen again at the same address.
    pub async fn restore(&mut self) {
        if self.stop.is_some() {
            return;
        }
        let listener = TcpListener::bind(self.address).await.unwrap();
        self.stop = Some(serve(listener, self.shared.clone()));
    }

    /// The door moves: the old address refuses, the next one answers.
    pub async fn change_address(&mut self) {
        let (listener, address) = self.next.take().expect("the door has already moved");
        self.simulate_disconnect();
        self.address = address;
        self.stop = Some(serve(listener, self.shared.clone()));
    }

    /// Every open socket stops answering anything, pings included.
    pub fn pause(&self) {
        for socket in self.shared.sockets.lock().unwrap().iter() {
            #[allow(clippy::let_underscore_must_use, reason = "a socket already gone needs no pausing")]
            let _ = socket.send(Command::Pause);
        }
    }

    fn drop_sockets(&self) {
        for socket in self.shared.sockets.lock().unwrap().drain(..) {
            #[allow(clippy::let_underscore_must_use, reason = "a socket already gone needs no dropping")]
            let _ = socket.send(Command::Drop);
        }
    }
}

impl Drop for MockDoor {
    fn drop(&mut self) {
        self.simulate_disconnect();
    }
}

/// Accept sockets until told to stop; dropping the listener is what refuses later dials.
fn serve(listener: TcpListener, shared: Arc<Shared>) -> oneshot::Sender<()> {
    let (stop, mut stopped) = oneshot::channel::<()>();
    tokio::spawn(async move {
        loop {
            tokio::select! {
                accepted = listener.accept() => {
                    let Ok((stream, _)) = accepted else { break };
                    tokio::spawn(door(stream, shared.clone()));
                }
                _ = &mut stopped => break,
            }
        }
        drop(listener);
    });
    stop
}

async fn door(stream: TcpStream, shared: Arc<Shared>) {
    let Ok(socket) = tokio_tungstenite::accept_async(stream).await else { return };
    let (mut sink, mut source) = socket.split();
    let (commands, mut command) = mpsc::unbounded_channel::<Command>();
    shared.sockets.lock().unwrap().push(commands);

    /* The hello, and a welcome — unless the door is told to keep quiet. */
    let hello = loop {
        tokio::select! {
            next = source.next() => match next {
                Some(Ok(Message::Binary(bytes))) => break bytes,
                Some(Ok(Message::Ping(payload))) => { let _ = sink.send(Message::Pong(payload)).await; }
                Some(Ok(_)) => continue,
                _ => return,
            },
            received = command.recv() => match received {
                Some(Command::Pause) => { park(&mut command).await; return }
                _ => return,
            },
        }
    };
    shared.counters.hellos.fetch_add(1, Ordering::SeqCst);
    if *shared.behaviour.lock().unwrap() == Behaviour::DropHello {
        /* Hold the socket open, saying nothing, until it is dropped. */
        loop {
            tokio::select! {
                next = source.next() => if next.is_none() { return },
                received = command.recv() => match received {
                    Some(Command::Pause) => { park(&mut command).await; return }
                    _ => return,
                },
            }
        }
    }
    let Ok((welcome, mut sealer, mut opener)) = shared.home.welcome(&hello) else { return };
    if sink.send(Message::Binary(Bytes::from(welcome))).await.is_err() {
        return;
    }

    loop {
        tokio::select! {
            next = source.next() => {
                match next {
                    Some(Ok(Message::Binary(bytes))) => {
                        let Ok(plain) = opener.open(&bytes) else { return };
                        let Some(Plain::Control(text)) = decode_plain(&plain) else { continue };
                        let Ok(control): Result<Value, _> = serde_json::from_str(text) else { continue };
                        let id = control.get("id").and_then(Value::as_u64).unwrap_or(0) as u32;
                        match control.get("t").and_then(Value::as_str) {
                            Some("req") => {
                                shared.counters.requests.fetch_add(1, Ordering::SeqCst);
                                let behaviour = *shared.behaviour.lock().unwrap();
                                let path = control.get("path").and_then(Value::as_str).unwrap_or("/").to_owned();
                                if behaviour == Behaviour::StallHead {
                                    continue;
                                }
                                let head = json!({ "t": "res", "id": id, "status": 200, "headers": { "content-type": "text/plain" } });
                                let mut frames = vec![encode_control(&head.to_string()), chunk(id, path.as_bytes())];
                                if behaviour == Behaviour::Answer {
                                    frames.push(encode_control(&json!({ "t": "end", "id": id }).to_string()));
                                }
                                for frame in frames {
                                    let Ok(sealed) = sealer.seal(&frame) else { return };
                                    if sink.send(Message::Binary(Bytes::from(sealed))).await.is_err() {
                                        return;
                                    }
                                }
                            }
                            Some("abort") => {
                                shared.counters.aborts.fetch_add(1, Ordering::SeqCst);
                            }
                            _ => {}
                        }
                    }
                    Some(Ok(Message::Ping(payload))) => {
                        if sink.send(Message::Pong(payload)).await.is_err() {
                            return;
                        }
                    }
                    Some(Ok(Message::Close(_))) | None | Some(Err(_)) => return,
                    Some(Ok(_)) => continue,
                }
            }
            received = command.recv() => match received {
                Some(Command::Pause) => { park(&mut command).await; return }
                _ => return,
            },
        }
    }
}

/// Paused: read nothing, answer nothing, until the socket is dropped.
async fn park(command: &mut mpsc::UnboundedReceiver<Command>) {
    while let Some(Command::Pause) = command.recv().await {}
}

/// A body chunk frame: `[1][id BE][data]`, as `seal.ts` frames one.
fn chunk(id: u32, data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(5 + data.len());
    out.push(1);
    out.extend_from_slice(&id.to_be_bytes());
    out.extend_from_slice(data);
    out
}
