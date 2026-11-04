//! Settings › Storage: the row `05-forms-settings` draws under This Mac, one line per machine, as
//! `sessions.storage` answers it: what its sessions and clones take of its disk, and how many
//! sessions and worktrees it holds; and the lifecycle timings (when a session rests, when its
//! worktree goes), which are Home's settings and edit as any setting does. It replaces the TS
//! Archive page: no restore or delete list, and no Clean up press until the daemon serves one.

use dioxus::prelude::*;
use tend_wire::next::{StorageLine, StorageSizes};

use crate::catalog::setting::{Setting, SettingView};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StorageView {
    pub lines: Vec<StorageLine>,
    pub timings: Vec<SettingView>,
}

/// Bytes as the design writes them: whole gigabytes, one decimal under ten, megabytes under one.
pub fn bytes_words(bytes: u64) -> String {
    let gb = bytes as f64 / 1e9;
    match gb {
        gb if gb >= 10.0 => format!("{gb:.0} GB"),
        gb if gb >= 1.0 => format!("{gb:.1} GB"),
        _ => format!("{:.0} MB", bytes as f64 / 1e6),
    }
}

/// A machine's storage line in words.
pub fn storage_words(line: &StorageLine) -> String {
    match line {
        StorageLine::Read { machine, live, archived, worktrees, sizes } => {
            let sizes = match sizes {
                StorageSizes::Measured { held_bytes, disk_bytes } => {
                    format!("Sessions and clones: {} of {}", bytes_words(*held_bytes), bytes_words(*disk_bytes))
                }
                StorageSizes::Unmeasured { why } => format!("Sizes not measured: {why}"),
            };
            format!("{machine} · {sizes} · {live} live, {archived} archived, {worktrees} worktrees")
        }
        StorageLine::Unread { machine, why } => format!("{machine} · Not read: {why}"),
    }
}

#[component]
pub fn Storage(s: StorageView) -> Element {
    rsx! {
        div { "data-setrow": "", "data-storage": "",
            div { "data-grow": "",
                span { "Storage" }
                for line in s.lines {
                    small { key: "{line.machine()}", "data-storage-line": "{line.machine()}", "{storage_words(&line)}" }
                }
            }
        }
        for timing in s.timings {
            Setting { key: "{timing.setting.id}.{timing.setting.path:?}", s: timing }
        }
    }
}
