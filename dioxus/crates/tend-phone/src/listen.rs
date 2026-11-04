//! The door on a port: a WebSocket a phone dials straight, listening only while phone access is on.
//! Each pipe is still sealed to the fingerprint the phone pinned, so this socket carries nothing a
//! network can read; the relay link, when it comes, fills the same `door` seam.

use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;

use tend_line::over_websocket;
use tend_wire::r#gen::types::{GatewayLine, GatewayLineKind};
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::task::JoinHandle;

use crate::door::HANDSHAKE;
use crate::{Gateway, lock};

/// How long a port another daemon still holds is left before asking for it again, as a handover
/// hands the port over only once the old daemon has gone.
const BIND_AGAIN: Duration = Duration::from_secs(1);

/// Who may reach the door.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reach {
    /// Phones on this computer's network.
    Network,
    /// Only this computer: a simulator, or a daemon run for a test, which asks no firewall anything.
    ThisMachine,
}

/// The door while it listens: what `status` reports.
#[derive(Clone)]
pub(crate) struct Open {
    pub(crate) port: u16,
    pub(crate) lines: Vec<GatewayLine>,
}

/// The door's life: dropped, it stops listening.
pub struct Listening(JoinHandle<()>);

impl Drop for Listening {
    fn drop(&mut self) {
        self.0.abort();
    }
}

/// The address this computer's default route leaves from. Connecting a UDP socket sends nothing; the
/// address is one no network routes.
/// shortcut: the one address, until a computer on two networks needs a door on each.
async fn network_address() -> Option<IpAddr> {
    let socket = UdpSocket::bind(SocketAddr::from((Ipv4Addr::UNSPECIFIED, 0))).await.ok()?;
    socket.connect(SocketAddr::from((Ipv4Addr::new(192, 0, 2, 1), 9))).await.ok()?;
    socket.local_addr().ok().map(|address| address.ip())
}

impl Reach {
    fn bound(self) -> IpAddr {
        match self {
            Self::Network => IpAddr::V4(Ipv4Addr::UNSPECIFIED),
            Self::ThisMachine => IpAddr::V4(Ipv4Addr::LOCALHOST),
        }
    }

    async fn line(self, port: u16) -> Vec<GatewayLine> {
        let address = match self {
            Self::Network => network_address().await,
            Self::ThisMachine => Some(IpAddr::V4(Ipv4Addr::LOCALHOST)),
        };
        address.into_iter().map(|address| GatewayLine { kind: GatewayLineKind::Lan, url: format!("ws://{}/", SocketAddr::new(address, port)) }).collect()
    }
}

impl Gateway {
    /// Keeps the door open while phone access is on, on the port this gateway was opened with.
    pub fn listen(&self, reach: Reach) -> Listening {
        let gateway = self.clone();
        Listening(tokio::spawn(async move { gateway.keep_door(reach).await }))
    }

    async fn keep_door(&self, reach: Reach) {
        let mut gate = self.0.gate.subscribe();
        loop {
            if gate.borrow_and_update().enabled {
                match TcpListener::bind(SocketAddr::new(reach.bound(), self.0.port)).await {
                    Ok(listener) => {
                        self.serve_door(&listener, reach).await;
                        *lock(&self.0.door) = None;
                        continue;
                    }
                    Err(error) => {
                        tracing::warn!(%error, port = self.0.port, "the phone door could not listen");
                        let w = &self.0.w;
                        w.timers.sleep_until(w.clock.now() + BIND_AGAIN).await;
                        continue;
                    }
                }
            }
            if gate.changed().await.is_err() {
                return;
            }
        }
    }

    /// Takes pipes until phone access goes off.
    async fn serve_door(&self, listener: &TcpListener, reach: Reach) {
        let Ok(port) = listener.local_addr().map(|address| address.port()) else { return };
        *lock(&self.0.door) = Some(Open { port, lines: reach.line(port).await });
        let mut gate = self.0.gate.subscribe();
        let accepting = async {
            loop {
                match listener.accept().await {
                    Ok((stream, _)) => {
                        let gateway = self.clone();
                        tokio::spawn(async move { gateway.pipe(stream).await });
                    }
                    Err(error) => tracing::warn!(%error, "the phone door missed a pipe"),
                }
            }
        };
        tokio::select! {
            () = accepting => {}
            _ = gate.wait_for(|gate| !gate.enabled) => {}
        }
    }

    /// One dialed socket: a WebSocket within the handshake's time, then the door.
    async fn pipe(&self, stream: TcpStream) {
        let w = &self.0.w;
        let opened = tokio::select! {
            opened = tokio_tungstenite::accept_async(stream) => opened,
            () = w.timers.sleep_until(w.clock.now() + HANDSHAKE) => return,
        };
        match opened {
            Ok(socket) => self.door(over_websocket(socket)).await,
            Err(error) => tracing::debug!(%error, "a phone's pipe did not open"),
        }
    }
}
