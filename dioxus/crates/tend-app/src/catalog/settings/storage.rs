//! Settings › Storage: what Tend keeps on disk in one line, and the lifecycle timings (when a
//! session rests, when its worktree goes), which are Home's settings and edit as any setting does.
//! It replaces the TS Archive page: no restore or delete list.

use dioxus::prelude::*;

use crate::catalog::setting::{Setting, SettingView};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StorageView {
    pub line: String,
    pub timings: Vec<SettingView>,
}

#[component]
pub fn Storage(s: StorageView) -> Element {
    rsx! {
        div { "data-storage": "",
            p { "data-storage-line": "", "{s.line}" }
            for timing in s.timings {
                Setting { key: "{timing.setting.id}.{timing.setting.path:?}", s: timing }
            }
        }
    }
}
