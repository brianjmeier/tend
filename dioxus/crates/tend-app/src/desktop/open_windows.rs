//! A24 on screen: every window of the layout is an OS window of its own, each drawn by the same root
//! with its own hold on the daemon, as each TS window ran its own client
//! (`renderer/app/DetachedBoardWindow.tsx:84`). The windows share one layout and the piece being
//! dragged; a window the layout no longer holds closes itself (`DetachedBoardWindow.tsx:96`), and one
//! closed by its close button leaves the layout (`own-window-shell.ts` `onClosed`). Quitting closes
//! nothing, so every window comes back at launch.

use std::cell::RefCell;
use std::collections::HashSet;
use std::rc::Rc;

use dioxus::desktop::tao::event::{Event, WindowEvent};
use dioxus::desktop::{LogicalPosition, LogicalSize, WindowBuilder, WindowCloseBehaviour, use_window, use_wry_event_handler, window};
use dioxus::prelude::*;
use tend_world::World;
use tokio::sync::watch;

use super::shell::{chrome, sheeted};
use super::{App, Shell};
use crate::options::Options;
use crate::windows::{Layout, Piece, WindowId, save_layout};

/// What every open window shares: the layout, the piece being dragged, and which windows are on screen.
#[derive(Clone)]
struct Windows {
    layout: Rc<watch::Sender<Layout>>,
    dragging: Rc<watch::Sender<Option<Piece>>>,
    open: Rc<RefCell<HashSet<WindowId>>>,
}

/// The window a root opened for another draws; such a root leaves `--session` and the self-check to
/// the launched one.
#[derive(Clone, Copy)]
struct Opened(WindowId);

/// What this root draws: its window (none when the layout holds none), and the layout every window
/// shares.
pub struct Drawn {
    pub id: Option<WindowId>,
    pub layout: Signal<Layout>,
}

/// This root's window of the shared layout. The launched root draws the layout's first window and
/// shares the layout from `shell`; each change is kept for the next launch, opens a window for each
/// one the layout holds that is not on screen, and closes this one once the layout drops it.
pub fn use_windows(world: &World, shell: &Shell, options: &Options) -> Drawn {
    let opened = use_hook(try_consume_context::<Opened>);
    let windows = use_hook(|| {
        try_consume_context::<Windows>().unwrap_or_else(|| Windows {
            layout: Rc::new(watch::channel(shell.layout.clone()).0),
            dragging: Rc::new(watch::channel(None).0),
            open: Rc::default(),
        })
    });
    let id = use_hook(|| {
        let id = opened.map(|Opened(id)| id).or_else(|| windows.layout.borrow().windows.first().map(|window| window.id));
        windows.open.borrow_mut().extend(id);
        id
    });
    let layout = use_shared(&windows.layout);
    let dragging = use_shared(&windows.dragging);
    use_context_provider(move || dragging);
    let (saving, kept) = (windows.layout.clone(), (world.files.clone(), shell.install.clone()));
    use_future(move || {
        let (mut seen, (files, install)) = (saving.subscribe(), kept.clone());
        async move {
            if opened.is_some() {
                return;
            }
            while seen.changed().await.is_ok() {
                let now = seen.borrow_and_update().clone();
                if let Err(error) = save_layout(&install, files.as_ref(), &now).await {
                    tracing::warn!("the layout was not kept: {error}");
                }
            }
        }
    });

    let (keeping, ports) = (windows.clone(), (world.clone(), shell.clone(), options.clone()));
    use_effect(move || {
        let now = layout.read().clone();
        let (world, shell, options) = &ports;
        let missing: Vec<WindowId> = now.windows.iter().map(|window| window.id).filter(|id| !keeping.open.borrow().contains(id)).collect();
        for other in missing {
            keeping.open.borrow_mut().insert(other);
            let dom = VirtualDom::new(App)
                .with_root_context(Options { session: None, self_check: None, ..options.clone() })
                .with_root_context(world.clone())
                .with_root_context(shell.clone())
                .with_root_context(keeping.clone())
                .with_root_context(Opened(other));
            let _ = window().new_window(dom, sheeted(beside_this_window()).with_close_behaviour(WindowCloseBehaviour::WindowCloses));
        }
        if let Some(id) = id
            && now.window(id).is_none()
            && keeping.open.borrow_mut().remove(&id)
        {
            // shortcut: the launched window hides rather than closes (A6), so the app and the Dock's
            // reopening stay; it draws nothing until a relaunch draws the layout's first window in it.
            window().close();
        }
    });

    let (closing, this) = (windows.clone(), use_window().window.id());
    use_wry_event_handler(move |event, _| {
        if let (Some(Opened(id)), Event::WindowEvent { window_id, event: WindowEvent::CloseRequested, .. }) = (opened, event)
            && *window_id == this
        {
            closing.open.borrow_mut().remove(&id);
            closing.layout.send_modify(|held| held.close_window(id));
        }
    });

    Drawn { id, layout }
}

/// A new window's frame, as the TS shell placed a window it opened (`boards/own-window.ts`
/// `besideThisWindow`, `DETACHED_STATION_SIZE`): 120 points right of and below the window opening it,
/// so it never opens hidden behind it, where WebKit would not draw it. shortcut: a window's frame is
/// not kept, so each comes back here at launch; keep it in the layout when that matters.
fn beside_this_window() -> WindowBuilder {
    let this = &window().window;
    let at = this.outer_position().map(|at| at.to_logical::<f64>(this.scale_factor())).unwrap_or_default();
    chrome().with_position(LogicalPosition::new(at.x + 120.0, at.y + 120.0)).with_inner_size(LogicalSize::new(960.0, 720.0))
}

/// A signal of this window that follows `shared`: what another window sends lands here, and what
/// this window writes is sent to the others. Its own sends coming back are not taken again, so writes
/// faster than the channel (a seam's drag) never land an older one over a newer.
fn use_shared<T: Clone + PartialEq + 'static>(shared: &Rc<watch::Sender<T>>) -> Signal<T> {
    let mut held = use_signal(|| shared.borrow().clone());
    let sent = use_hook(|| Rc::new(RefCell::new(None::<T>)));
    let (following, echo) = (shared.clone(), sent.clone());
    use_future(move || {
        let (mut seen, echo) = (following.subscribe(), echo.clone());
        async move {
            while seen.changed().await.is_ok() {
                let now = seen.borrow_and_update().clone();
                if echo.borrow().as_ref() != Some(&now) && *held.peek() != now {
                    held.set(now);
                }
            }
        }
    });
    let sending = shared.clone();
    use_effect(move || {
        let now = held.read().clone();
        sending.send_if_modified(|was| {
            let changed = *was != now;
            if changed {
                *was = now.clone();
                *sent.borrow_mut() = Some(now);
            }
            changed
        });
    });
    held
}
