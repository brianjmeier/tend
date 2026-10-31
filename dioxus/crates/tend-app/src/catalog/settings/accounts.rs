//! Settings › Accounts: each machine's credentials, and the daily reset each declares per usage
//! window, written through `accounts.schedule`. A declared reset shows at once and rolls back with
//! why when the daemon refuses it.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_wire::r#gen::types::{
    AccountRow, AccountsListAnswer, AccountsScheduleInput, CredentialAvailability, CredentialAvailabilityInput, CredentialAvailabilityKind,
};

use crate::catalog::conversation::composer::Call;

/// The daemon's `accounts.schedule`.
pub trait AccountWrites {
    fn schedule<'a>(&'a self, input: &'a AccountsScheduleInput) -> Call<'a, ()>;
}

/// The program's id as the wire spells it.
fn program(row: &AccountRow) -> String {
    serde_json::to_value(&row.program).ok().and_then(|id| id.as_str().map(str::to_owned)).unwrap_or_default()
}

fn input(reset: &CredentialAvailability) -> CredentialAvailabilityInput {
    let CredentialAvailability { kind, window, at, zone } = reset.clone();
    CredentialAvailabilityInput { kind, window, at, zone }
}

/// `resets` with `window` resetting daily at `at` in `zone`, in place of any reset it had.
pub fn with_reset(resets: &[CredentialAvailability], window: &str, at: &str, zone: &str) -> Vec<CredentialAvailability> {
    let declared = CredentialAvailability { kind: CredentialAvailabilityKind::Scheduled, window: window.to_owned(), at: at.to_owned(), zone: zone.to_owned() };
    resets.iter().filter(|reset| reset.window != window).cloned().chain([declared]).collect()
}

/// One reset in words.
pub fn reset_words(reset: &CredentialAvailability) -> String {
    format!("{} resets daily at {} ({})", reset.window, reset.at, reset.zone)
}

/// Declares `next` as `row`'s resets on `machine`: shown at once, then the resets as they were and
/// why if the daemon refuses.
pub async fn declare(
    writes: &dyn AccountWrites,
    machine: &str,
    row: &AccountRow,
    next: Vec<CredentialAvailability>,
    show: &mut dyn FnMut(Vec<CredentialAvailability>, Option<String>),
) {
    show(next.clone(), None);
    let schedule =
        AccountsScheduleInput { machine: machine.to_owned(), program: program(row), name: row.name.clone(), availability: next.iter().map(input).collect() };
    if let Err(why) = writes.schedule(&schedule).await {
        show(row.availability.clone(), Some(why));
    }
}

#[component]
pub fn Accounts(hosts: AccountsListAnswer) -> Element {
    rsx! {
        div { "data-accounts": "",
            for host in hosts.hosts {
                div { key: "{host.machine}", "data-machine": "{host.machine}",
                    h3 { "{host.machine}" }
                    for row in host.accounts {
                        Account { key: "{program(&row)}.{row.name}", machine: host.machine.clone(), row }
                    }
                }
            }
        }
    }
}

#[component]
fn Account(machine: String, row: AccountRow) -> Element {
    // shortcut: until C8 names `Rc<dyn AccountWrites>` as a root context, an account without one is
    // drawn with its reset form disabled.
    let writes = try_use_context::<Rc<dyn AccountWrites>>();
    let off = writes.is_none();
    let mut resets = use_signal(|| row.availability.clone());
    let mut refused = use_signal(|| None::<String>);
    let mut window = use_signal(String::new);
    let mut at = use_signal(String::new);
    let mut zone = use_signal(String::new);
    let title = format!("{} · {}", program(&row), row.name);
    let on_submit = move |event: FormEvent| {
        event.prevent_default();
        let Some(writes) = writes.clone() else { return };
        let (machine, row) = (machine.clone(), row.clone());
        let next = with_reset(&resets.peek(), &window.peek(), &at.peek(), &zone.peek());
        spawn(async move {
            declare(writes.as_ref(), &machine, &row, next, &mut |now, why| {
                resets.set(now);
                refused.set(why);
            })
            .await
        });
    };
    rsx! {
        div { "data-account": "{title}",
            h4 { "{title}" }
            ul {
                for reset in resets.read().iter() {
                    li { key: "{reset.window}", "{reset_words(reset)}" }
                }
            }
            form { "data-declare-reset": "", onsubmit: on_submit,
                input { aria_label: "Window", disabled: off, value: "{window}", oninput: move |event| window.set(event.value()) }
                input { r#type: "time", aria_label: "Resets at", disabled: off, value: "{at}", oninput: move |event| at.set(event.value()) }
                input { aria_label: "Time zone", disabled: off, value: "{zone}", oninput: move |event| zone.set(event.value()) }
                button { r#type: "submit", disabled: off, "Declare a daily reset" }
            }
            if let Some(why) = refused.read().clone() {
                p { role: "alert", "data-refused": "", "{why}" }
            }
        }
    }
}
