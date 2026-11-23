use std::sync::{Mutex, PoisonError};

use tauri::{Builder, Runtime, State, Url};

pub const SCHEME: &str = "tend-gardens";

pub const KIND: &str = "phone";

pub const LINK_BOUND: usize = 4096;

#[derive(Default)]
pub struct Opened(Mutex<Option<String>>);

impl Opened {
    pub fn keep(&self, urls: Vec<Url>) {
        if let Some(link) = urls.into_iter().rfind(|url| url.scheme() == SCHEME && url.as_str().len() <= LINK_BOUND) {
            *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(link.into());
        }
    }

    pub fn take(&self) -> Option<String> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).take()
    }
}

#[tauri::command]
fn shell_kind() -> &'static str {
    KIND
}

#[tauri::command]
fn opened_link(opened: State<'_, Opened>) -> Option<String> {
    opened.take()
}

pub fn phone<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    builder.manage(Opened::default()).invoke_handler(tauri::generate_handler![shell_kind, opened_link])
}
