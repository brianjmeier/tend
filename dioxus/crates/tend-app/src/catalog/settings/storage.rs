//! Settings › Storage: what each machine's sessions keep on disk in one line, as
//! `sessions.storage` answers it, and the lifecycle timings (when a session rests, when its
//! worktree goes), which are Home's settings and edit as any setting does. It replaces the TS
//! Archive page: no restore or delete list.

use dioxus::prelude::*;
use tend_wire::next::StorageLine;

use crate::catalog::setting::{Setting, SettingView};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StorageView {
    pub lines: Vec<StorageLine>,
    pub timings: Vec<SettingView>,
}

/// A machine's storage line in words.
pub fn storage_words(line: &StorageLine) -> String {
    let StorageLine { machine, live, archived, worktrees } = line;
    format!("{machine}: {live} live, {archived} archived, {worktrees} worktrees")
}

#[component]
pub fn Storage(s: StorageView) -> Element {
    rsx! {
        div { "data-storage": "",
            for line in s.lines {
                p { key: "{line.machine}", "data-storage-line": "{line.machine}", "{storage_words(&line)}" }
            }
            for timing in s.timings {
                Setting { key: "{timing.setting.id}.{timing.setting.path:?}", s: timing }
            }
        }
    }
}
