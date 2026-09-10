//! The sealed connection and loopback door used by both native shells.
/* `#[tauri::command]` on an async command with reference inputs (tauri-macros
   2.6.3, `command/wrapper.rs`) emits `let _: &dyn AsyncCommandMustReturnResult
   = &_check;` inside a module-level `const _`, spanned to the command's return
   type; no attribute on the command or on `generate_handler!` reaches it, so
   the allow is this file's alone: every submodule declared below re-denies
   the lint, and every real `let _ =` in this file still carries its own
   reason or handles its result. */
#![allow(clippy::let_underscore_must_use, reason = "tauri::command's async return-type check expands to a module-level non-binding let")]

#[deny(clippy::let_underscore_must_use)]
pub mod line;
#[deny(clippy::let_underscore_must_use)]
pub mod proxy;
#[deny(clippy::let_underscore_must_use)]
pub mod seal;
#[deny(clippy::let_underscore_must_use)]
pub mod state;

use std::sync::Arc;
use tauri::State;

/// The keeper the shell holds, and the door in front of it.
#[derive(Default)]
pub struct Held(tokio::sync::Mutex<Option<(Arc<line::LineKeeper>, proxy::LocalDoor)>>);

impl Held {
    /// Hold this line and door, closing whatever was held before.
    async fn hold(&self, next: Option<(Arc<line::LineKeeper>, proxy::LocalDoor)>) {
        let mut slot = self.0.lock().await;
        if let Some((keeper, door)) = slot.take() {
            door.close();
            keeper.close().await;
        }
        *slot = next;
    }
}

/// Keep a sealed line to the first of `lines` that answers under
/// `fingerprint`, behind a local door. Answers the door's URL —
/// `http://127.0.0.1:<port>/` — for the webview to navigate to. The first
/// dial happens here, so a home that is not there is refused now, with
/// its reason; later drops are redialed behind the door on demand.
#[tauri::command]
pub(crate) async fn open_line(held: State<'_, Held>, lines: Vec<String>, fingerprint: String) -> Result<String, String> {
    let keeper = Arc::new(line::LineKeeper::new(lines, fingerprint));
    keeper.line().await.map_err(|error| error.to_string())?;
    let door = proxy::open(keeper.clone()).await.map_err(|error| error.to_string())?;
    let answer = door.url();
    held.hold(Some((keeper, door))).await;
    Ok(answer)
}

/// Whether the kept line is up right now; false between a drop and the
/// next request's redial.
#[tauri::command]
pub(crate) async fn line_alive(held: State<'_, Held>) -> Result<bool, String> {
    let slot = held.0.lock().await;
    match slot.as_ref() {
        Some((keeper, _)) => Ok(keeper.alive().await),
        None => Ok(false),
    }
}

/// The kept line's typed state — `connection-state.ts`'s union, the same
/// one the desk reads for a machine — so the launcher can say
/// "heartbeat missed" or "reconnecting, attempt 3" rather than "alive: false".
#[tauri::command]
pub(crate) async fn line_state(held: State<'_, Held>) -> Result<state::ConnectionState, String> {
    let slot = held.0.lock().await;
    match slot.as_ref() {
        Some((keeper, _)) => Ok(keeper.state()),
        None => Err("no line is held".to_string()),
    }
}

#[tauri::command]
pub(crate) async fn close_line(held: State<'_, Held>) -> Result<(), String> {
    held.hold(None).await;
    Ok(())
}
