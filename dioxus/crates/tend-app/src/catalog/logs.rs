//! The daemon's log groups (D7): each kind of trouble, by machine, said as Upkeep's brief says it
//! (`upkeep/brief.ts`): how often, across which sessions or subjects since when, and when last.
//! Read again every [`READ_EVERY`] where the root gives the daemon and a clock.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_wire::r#gen::types::{LogGroup, LogGroupKind, LogsGroupsAnswer};

use super::conversation::READ_EVERY;
use super::conversation::composer::{Call, ComposerPorts};

/// The daemon's `logs.groups`.
pub trait Logs {
    fn groups(&self) -> Call<'_, LogsGroupsAnswer>;
}

fn times(count: &serde_json::Number) -> String {
    match count.as_u64() {
        Some(1) => "1 time".to_owned(),
        _ => format!("{count} times"),
    }
}

/// How far a group reaches: its count alone, or across the sessions or subjects it names.
pub fn spread(group: &LogGroup) -> String {
    if group.subjects.is_empty() {
        return format!("×{} · first {}", group.count, group.first_at);
    }
    let many = u64::try_from(group.subjects.len()).unwrap_or(u64::MAX).saturating_add(group.more_subjects.as_u64().unwrap_or(0));
    let noun = match (group.subjects.iter().all(|subject| subject.id.starts_with("s-")), many) {
        (true, 1) => "session",
        (true, _) => "sessions",
        (false, 1) => "subject",
        (false, _) => "subjects",
    };
    format!("{} across {many} {noun} since {}", times(&group.count), group.first_at)
}

/// Each subject a group names, with its own count and when it was last seen.
pub fn subjects(group: &LogGroup) -> Option<String> {
    let mut lines: Vec<String> =
        group.subjects.iter().map(|subject| format!("{} {}, last at {}", subject.id, times(&subject.count), subject.last_at)).collect();
    if group.more_subjects.as_u64().is_some_and(|more| more > 0) {
        lines.push(format!("+{} more", group.more_subjects));
    }
    (!lines.is_empty()).then(|| lines.join(" · "))
}

fn kind(kind: &LogGroupKind) -> &'static str {
    match kind {
        LogGroupKind::Error => "error",
        LogGroupKind::Git => "git",
        LogGroupKind::Stall => "stall",
        LogGroupKind::Threw => "threw",
    }
}

#[component]
pub fn LogGroups(answer: LogsGroupsAnswer) -> Element {
    let groups: Vec<(String, LogGroup)> =
        answer.hosts.into_iter().flat_map(|host| host.groups.into_iter().map(move |group| (host.machine.clone(), group))).collect();
    rsx! {
        section { "data-logs": "", aria_label: "Logs",
            if groups.is_empty() {
                p { "Nothing logged" }
            }
            ul {
                for (machine, group) in groups {
                    li { key: "{machine}-{group.key}", "data-log-group": "{group.key}",
                        p { "data-log-head": "", "{machine} · {kind(&group.kind)} · {spread(&group)} · last {group.last_at}" }
                        p { "{group.message}" }
                        for line in group.detail.iter() {
                            code { key: "{line}", "{line}" }
                        }
                        if let Some(line) = subjects(&group) {
                            p { "data-log-subjects": "", "{line}" }
                        }
                    }
                }
            }
            if !answer.unreachable.is_empty() {
                p { role: "status", "{answer.unreachable.len()} machine(s) did not answer" }
            }
        }
    }
}

/// The settings board's logs region.
#[component]
pub fn ShowLogs() -> Element {
    let (logs, ports) = (try_use_context::<Rc<dyn Logs>>(), try_use_context::<ComposerPorts>());
    let mut read = use_signal(|| None::<Result<LogsGroupsAnswer, String>>);
    use_future(move || {
        let (logs, ports) = (logs.clone(), ports.clone());
        async move {
            let (Some(logs), Some(ports)) = (logs, ports) else { return };
            loop {
                let now = Some(logs.groups().await);
                if *read.peek() != now {
                    read.set(now);
                }
                ports.timers.sleep_until(ports.clock.now() + READ_EVERY).await;
            }
        }
    });
    rsx! {
        div { "data-own": "logs",
            super::health::ShowHealthLog {}
            match read() {
                None => rsx! { p { role: "status", "Reading the logs…" } },
                Some(Ok(answer)) => rsx! { LogGroups { answer } },
                Some(Err(why)) => rsx! { p { role: "alert", "{why}" } },
            }
        }
    }
}
