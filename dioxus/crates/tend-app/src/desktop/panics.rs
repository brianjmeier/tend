//! A panic's words on the window. Dioxus catches a component's panic and hands its boundary only
//! `Encountered panic: Any { .. }`, so the process's panic hook keeps the text for [`Caught`] to show.

use std::cell::RefCell;

use dioxus::prelude::*;

thread_local! {
    /// The panic this thread hit last and no boundary has shown; a window draws on one thread.
    static LAST: RefCell<Option<String>> = const { RefCell::new(None) };
}

/// Keeps each panic's words from now on, and still reports it as before; call it once, from `main`.
pub fn keep_panic_words() {
    let reporting = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |panic| {
        LAST.set(Some(panic.to_string()));
        reporting(panic);
    }));
}

/// `children`, or the words of the panic that stopped them drawing.
#[component]
pub fn Caught(children: Element) -> Element {
    rsx! {
        ErrorBoundary {
            handle_error: |errors: ErrorContext| {
                let kept = LAST.take();
                let words = kept.or_else(|| errors.error().map(|error| error.to_string())).unwrap_or_default();
                rsx! { p { role: "alert", "data-panic": "", "Tend stopped drawing this window: {words}" } }
            },
            {children}
        }
    }
}
