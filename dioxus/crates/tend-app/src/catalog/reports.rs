//! The reports of a problem with Tend (D7), on Upkeep's board as `14-code-tendy#reports` draws
//! them: each machine's, newest first, with the build it was first filed on and how often it was
//! filed, and a machine that did not answer said once. Read again every
//! [`READ_EVERY`](super::conversation::READ_EVERY).

use dioxus::prelude::*;
use tend_wire::next::{KeptReport, MachineReports};

use super::conversation::composer::Call;
use super::conversation::use_read_every;

/// The daemon's `reports.kept`.
pub trait KeptReports {
    fn kept(&self) -> Call<'_, Vec<MachineReports>>;
}

fn filed(machine: &str, report: &KeptReport) -> String {
    let times = match report.count {
        1 => "once".to_owned(),
        count => format!("{count} times"),
    };
    format!("{machine} · build {} · filed {times}", report.build)
}

/// Each machine's reports, newest first, then the machines that did not answer.
#[component]
pub fn ReportRows(machines: Vec<MachineReports>) -> Element {
    let mut rows: Vec<(String, KeptReport)> = Vec::new();
    let mut unread: Vec<(String, String)> = Vec::new();
    for kept in machines {
        match kept {
            MachineReports::Read { machine, mut reports } => {
                reports.sort_by_key(|report| std::cmp::Reverse(report.number));
                rows.extend(reports.into_iter().map(|report| (machine.clone(), report)));
            }
            MachineReports::Unread { machine, why } => unread.push((machine, why)),
        }
    }
    let nothing = rows.is_empty() && unread.is_empty();
    rsx! {
        section { "data-reports": "", aria_label: "Reports",
            if nothing {
                p { "data-reports-empty": "", "Nothing reported." }
            }
            if !rows.is_empty() {
                ul {
                    for (machine, report) in rows {
                        li { key: "{machine}-{report.number}", "data-report": "{report.number}",
                            p { "data-report-head": "",
                                b { "#{report.number}" }
                                span { " · {report.title}" }
                            }
                            p { "data-report-filed": "", "{filed(&machine, &report)}" }
                            if let Some(fold) = &report.fold {
                                code { "{fold}" }
                            }
                        }
                    }
                }
            }
            for (machine, why) in unread {
                p { key: "{machine}", "data-report-unread": "", "{machine} did not answer: {why}" }
            }
        }
    }
}

/// Upkeep's Reports region.
#[component]
pub fn ShowReports() -> Element {
    let read = use_read_every::<dyn KeptReports, _>(|reports| reports.kept());
    rsx! {
        div { "data-own": "reports",
            match read() {
                None => rsx! { p { role: "status", "Reading the reports…" } },
                Some(Ok(machines)) => rsx! { ReportRows { machines } },
                Some(Err(why)) => rsx! { p { role: "alert", "{why}" } },
            }
        }
    }
}
