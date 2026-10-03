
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

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Behaviour {
    Answer,
    StallHead,
    StallBody,
    DropHello,
}

enum Command {
    Drop,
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

    pub fn simulate_disconnect(&mut self) {
        if let Some(stop) = self.stop.take() {
            #[allow(clippy::let_underscore_must_use, reason = "the listener may already be gone")]
            let _ = stop.send(());
        }
        self.drop_sockets();
    }

    pub async fn restore(&mut self) {
        if self.stop.is_some() {
            return;
        }
        let listener = TcpListener::bind(self.address).await.unwrap();
        self.stop = Some(serve(listener, self.shared.clone()));
    }

    pub async fn change_address(&mut self) {
        let (listener, address) = self.next.take().expect("the door has already moved");
        self.simulate_disconnect();
        self.address = address;
        self.stop = Some(serve(listener, self.shared.clone()));
    }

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

async fn park(command: &mut mpsc::UnboundedReceiver<Command>) {
    while let Some(Command::Pause) = command.recv().await {}
}

fn chunk(id: u32, data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(5 + data.len());
    out.push(1);
    out.extend_from_slice(&id.to_be_bytes());
    out.extend_from_slice(data);
    out
}
