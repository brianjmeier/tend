//! The door a line dials: a WebSocket to the relay, or to the home on the same network. `Dial` is the
//! port; `WebSocketDial` the real adapter and `FakeRelay` the in-process one, whose far ends a test
//! or the home's gateway answers.

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use futures::channel::mpsc;
use futures::stream::BoxStream;
use futures::{FutureExt, SinkExt, StreamExt};
use tend_world::{BoxFuture, Bytes};

/// One WebSocket frame. `Close` carries the code and reason the other end closed with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Frame {
    Binary(Bytes),
    Text(String),
    Ping,
    Pong,
    Close(u16, String),
}

/// One open WebSocket: frames to send, and frames heard until it drops.
pub struct Socket {
    pub send: mpsc::Sender<Frame>,
    pub recv: BoxStream<'static, Frame>,
}

pub trait Dial: Send + Sync {
    /// Opens a socket to `url`, or says why it could not.
    fn dial(&self, url: &str) -> BoxFuture<'_, Result<Socket, String>>;
}

const BUFFER: usize = 64;

fn channel() -> (mpsc::Sender<Frame>, mpsc::Receiver<Frame>) {
    mpsc::channel(BUFFER)
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Default)]
struct Relay {
    homes: Option<mpsc::UnboundedSender<Socket>>,
    refused: Vec<String>,
    silent: bool,
    dialed: Vec<String>,
}

/// A relay in memory. Every socket dialed reaches whoever took `homes`, as the home's end; the relay
/// answers the phone's pings itself, as a WebSocket peer does, until `silence`.
#[derive(Clone, Default)]
pub struct FakeRelay {
    relay: Arc<Mutex<Relay>>,
}

impl FakeRelay {
    /// The home's end of every socket dialed from now on.
    pub fn homes(&self) -> BoxStream<'static, Socket> {
        let (homes, sockets) = mpsc::unbounded();
        lock(&self.relay).homes = Some(homes);
        sockets.boxed()
    }

    /// Dials to `url` fail from now on.
    pub fn refuse(&self, url: &str) {
        lock(&self.relay).refused.push(url.to_owned());
    }

    /// Pings go unanswered from now on, though every socket stays open.
    pub fn silence(&self) {
        lock(&self.relay).silent = true;
    }

    /// Pings are answered again.
    pub fn answer(&self) {
        lock(&self.relay).silent = false;
    }

    /// Every url dialed, in order, refused ones included.
    pub fn dialed(&self) -> Vec<String> {
        lock(&self.relay).dialed.clone()
    }

    fn open(&self, url: &str) -> Result<Socket, String> {
        let mut relay = lock(&self.relay);
        relay.dialed.push(url.to_owned());
        if relay.refused.iter().any(|refused| refused == url) {
            return Err(format!("{url} refused the connection"));
        }
        let ((to_phone, phone_hears), (mut to_home, home_hears)) = (channel(), channel());
        let ((from_phone, mut phone_says), (mut pong, pongs)) = (channel(), channel());
        relay
            .homes
            .as_ref()
            .ok_or("no home is listening")?
            .unbounded_send(Socket { send: to_phone, recv: home_hears.boxed() })
            .map_err(|_| "the home stopped listening")?;
        let carrier = self.clone();
        tokio::spawn(async move {
            while let Some(frame) = phone_says.next().await {
                let delivered = match frame {
                    Frame::Ping if lock(&carrier.relay).silent => Ok(()),
                    Frame::Ping => pong.send(Frame::Pong).await,
                    frame => to_home.send(frame).await,
                };
                if delivered.is_err() {
                    break;
                }
            }
        });
        // The phone hears pongs until the home's end drops, as a socket's peer going away ends it.
        let heard = futures::stream::select(phone_hears.map(Some).chain(futures::stream::iter([None])), pongs.map(Some));
        Ok(Socket { send: from_phone, recv: heard.take_while(|frame| futures::future::ready(frame.is_some())).filter_map(futures::future::ready).boxed() })
    }
}

impl Dial for FakeRelay {
    fn dial(&self, url: &str) -> BoxFuture<'_, Result<Socket, String>> {
        futures::future::ready(self.open(url)).boxed()
    }
}

/// A real WebSocket (`ws://` or `wss://`), through tokio-tungstenite. Pongs to the far end's pings
/// are the library's.
pub struct WebSocketDial;

impl Dial for WebSocketDial {
    fn dial(&self, url: &str) -> BoxFuture<'_, Result<Socket, String>> {
        use tokio_tungstenite::tungstenite::Message;
        use tokio_tungstenite::tungstenite::protocol::CloseFrame;
        let url = url.to_owned();
        async move {
            let (socket, _) = tokio_tungstenite::connect_async(url.as_str()).await.map_err(|error| error.to_string())?;
            let (mut sink, mut stream) = socket.split();
            let ((send, mut outgoing), (mut heard, recv)) = (channel(), channel());
            tokio::spawn(async move {
                while let Some(frame) = outgoing.next().await {
                    let message = match frame {
                        Frame::Binary(bytes) => Message::Binary(bytes),
                        Frame::Text(text) => Message::Text(text.into()),
                        Frame::Ping => Message::Ping(Bytes::new()),
                        Frame::Pong => Message::Pong(Bytes::new()),
                        Frame::Close(code, reason) => Message::Close(Some(CloseFrame { code: code.into(), reason: reason.into() })),
                    };
                    if sink.send(message).await.is_err() {
                        return;
                    }
                }
                // The far end may already be gone; there is nobody left to tell.
                let _ = sink.close().await;
            });
            tokio::spawn(async move {
                while let Some(message) = stream.next().await {
                    let frame = match message {
                        Ok(Message::Binary(bytes)) => Frame::Binary(bytes),
                        Ok(Message::Text(text)) => Frame::Text(text.as_str().to_owned()),
                        Ok(Message::Pong(_)) => Frame::Pong,
                        Ok(Message::Ping(_) | Message::Frame(_)) => continue,
                        Ok(Message::Close(close)) => {
                            close.map_or(Frame::Close(1005, String::new()), |close| Frame::Close(close.code.into(), close.reason.as_str().to_owned()))
                        }
                        Err(error) => Frame::Close(1006, error.to_string()),
                    };
                    let last = matches!(frame, Frame::Close(..));
                    if heard.send(frame).await.is_err() || last {
                        return;
                    }
                }
            });
            Ok(Socket { send, recv: recv.boxed() })
        }
        .boxed()
    }
}
