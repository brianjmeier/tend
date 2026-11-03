//! Settings › Accounts: each machine's account homes, as `AccountSettings.tsx` draws them. The person
//! adds one for Claude Code, Codex or Pi, signs it in through the program's own login (the address
//! it offers opened in the browser, the code the page shows handed back), sees one signed out or
//! spent and when Tend tries it again, removes one, and declares the daily reset each window keeps.
//! A declared reset shows at once and rolls back with why when the daemon refuses it.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_wire::r#gen::types::{
    AccountRow, AccountState, AccountsAddInput, AccountsListAnswer, AccountsRemoveInput, AccountsScheduleInput, AccountsSignInBeginInput,
    AccountsSignInCompleteInput, CredentialAvailability, CredentialAvailabilityInput, CredentialAvailabilityKind, SignInStarted, SignInStatus,
};

use crate::catalog::conversation::composer::Call;

/// The daemon's account verbs.
pub trait AccountWrites {
    fn schedule<'a>(&'a self, input: &'a AccountsScheduleInput) -> Call<'a, ()>;
    fn add<'a>(&'a self, input: &'a AccountsAddInput) -> Call<'a, AccountRow>;
    fn remove<'a>(&'a self, input: &'a AccountsRemoveInput) -> Call<'a, ()>;
    fn begin<'a>(&'a self, input: &'a AccountsSignInBeginInput) -> Call<'a, SignInStarted>;
    fn complete<'a>(&'a self, input: &'a AccountsSignInCompleteInput) -> Call<'a, SignInStatus>;
}

/// The programs an account is added for, as the wire spells them, with their names.
pub const PROGRAMS: [(&str, &str); 3] = [("claude-code", "Claude Code"), ("codex", "Codex"), ("pi", "Pi")];

/// The program's id as the wire spells it.
fn program(row: &AccountRow) -> String {
    serde_json::to_value(&row.program).ok().and_then(|id| id.as_str().map(str::to_owned)).unwrap_or_default()
}

fn label(program: &str) -> &str {
    PROGRAMS.iter().find(|(id, _)| *id == program).map_or(program, |(_, label)| label)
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

/// A moment the daemon sent, as the person reads it.
fn moment(at: &str) -> String {
    at.parse::<jiff::Timestamp>().map_or_else(|_| at.to_owned(), |at| at.strftime("%b %-d %H:%M UTC").to_string())
}

/// Where an account stands, in words: signed out, spent until when and when Tend tries it again,
/// signed in, or not known.
pub fn state_words(row: &AccountRow) -> String {
    let exhausted = row.exhausted.as_ref().filter(|exhausted| exhausted.window != "signed_out");
    match (&row.state, exhausted) {
        (AccountState::SignedOut, _) => "Signed out · sign in to use it again".to_owned(),
        (_, Some(spent)) => {
            let frees = spent.until.as_deref().map(|until| format!("frees at {}", moment(until)));
            let tries = row.next_try.as_deref().map(|at| format!("tried again at {}", moment(at)));
            std::iter::once(format!("Spent ({})", spent.window)).chain(frees).chain(tries).collect::<Vec<_>>().join(" · ")
        }
        (AccountState::SignedIn, None) => "Signed in".to_owned(),
        (AccountState::Own | AccountState::Tag | AccountState::Unknown, None) => "Not known to be signed in".to_owned(),
    }
}

/// A sign-in's end in words; none while it is still running.
pub fn sign_in_words(status: &SignInStatus) -> Option<String> {
    match status {
        SignInStatus::SignedIn {} => Some("Signed in.".to_owned()),
        SignInStatus::Failed { detail } => Some(format!("The sign-in failed: {detail}")),
        SignInStatus::Checking { start_over: true } => Some("Still checking the code. Sign in again for a new link.".to_owned()),
        SignInStatus::Checking { start_over: false } | SignInStatus::Pending {} => None,
    }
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
                Host { key: "{host.machine}", machine: host.machine.clone(), rows: host.accounts }
            }
        }
    }
}

/// One machine's accounts, and the form that adds one there.
#[component]
fn Host(machine: String, rows: Vec<AccountRow>) -> Element {
    // shortcut: until C8 names `Rc<dyn AccountWrites>` as a root context, an account without one is
    // drawn with its forms disabled.
    let writes = try_use_context::<Rc<dyn AccountWrites>>();
    let off = writes.is_none();
    let mut rows = use_signal(|| rows);
    let mut program_id = use_signal(|| PROGRAMS[0].0.to_owned());
    let mut name = use_signal(String::new);
    let mut refused = use_signal(|| None::<String>);
    let at = machine.clone();
    let on_add = move |event: FormEvent| {
        event.prevent_default();
        let Some(writes) = writes.clone() else { return };
        let input = AccountsAddInput { machine: at.clone(), program: program_id.peek().clone(), name: name.peek().trim().to_owned() };
        spawn(async move {
            match writes.add(&input).await {
                Ok(row) => {
                    rows.write().push(row);
                    name.set(String::new());
                    refused.set(None);
                }
                Err(why) => refused.set(Some(why)),
            }
        });
    };
    rsx! {
        div { "data-machine": "{machine}",
            h3 { "{machine}" }
            for row in rows.read().iter().cloned() {
                Account {
                    key: "{program(&row)}.{row.name}",
                    machine: machine.clone(),
                    row: row.clone(),
                    on_removed: move |()| rows.write().retain(|kept| (program(kept), &kept.name) != (program(&row), &row.name)),
                }
            }
            form { "data-add-account": "", onsubmit: on_add,
                select { aria_label: "Program", disabled: off, value: "{program_id}", onchange: move |event| program_id.set(event.value()),
                    for (id, label) in PROGRAMS {
                        option { key: "{id}", value: id, "{label}" }
                    }
                }
                input { aria_label: "Account name", disabled: off, value: "{name}", oninput: move |event| name.set(event.value()) }
                button { r#type: "submit", disabled: off, "＋ Add account" }
            }
            if let Some(why) = refused.read().clone() {
                p { role: "alert", "data-refused": "", "{why}" }
            }
        }
    }
}

#[component]
fn Account(machine: String, row: AccountRow, on_removed: EventHandler<()>) -> Element {
    let writes = try_use_context::<Rc<dyn AccountWrites>>();
    let off = writes.is_none();
    let mut resets = use_signal(|| row.availability.clone());
    let mut state = use_signal(|| state_words(&row));
    let mut refused = use_signal(|| None::<String>);
    let mut started = use_signal(|| None::<SignInStarted>);
    let mut code = use_signal(String::new);
    let mut window = use_signal(String::new);
    let mut at = use_signal(String::new);
    let mut zone = use_signal(String::new);
    let id = program(&row);
    let title = format!("{} · {}", label(&id), row.name);
    let begin = AccountsSignInBeginInput { machine: machine.clone(), program: id.clone(), name: row.name.clone() };
    let remove = AccountsRemoveInput { machine: machine.clone(), program: id.clone(), name: row.name.clone() };
    let signs_in = matches!(row.state, AccountState::SignedOut | AccountState::Unknown);
    let (sign_in_writes, finish_writes, remove_writes, reset_writes) = (writes.clone(), writes.clone(), writes.clone(), writes);
    let on_sign_in = move |_| {
        let Some(writes) = sign_in_writes.clone() else { return };
        let begin = begin.clone();
        spawn(async move {
            match writes.begin(&begin).await {
                Ok(offer) => {
                    started.set(Some(offer));
                    refused.set(None);
                }
                Err(why) => refused.set(Some(why)),
            }
        });
    };
    let at_machine = machine.clone();
    let on_finish = move |event: FormEvent| {
        event.prevent_default();
        let (Some(writes), Some(offer)) = (finish_writes.clone(), started.peek().clone()) else { return };
        let input = AccountsSignInCompleteInput { machine: at_machine.clone(), key: offer.key, code: code.peek().clone() };
        spawn(async move {
            match writes.complete(&input).await {
                Ok(status) => {
                    let signed_in = status == SignInStatus::SignedIn {};
                    if let Some(words) = sign_in_words(&status) {
                        started.set(None);
                        match signed_in {
                            true => state.set(words),
                            false => refused.set(Some(words)),
                        }
                    }
                }
                Err(why) => refused.set(Some(why)),
            }
        });
    };
    let on_remove = move |_| {
        let Some(writes) = remove_writes.clone() else { return };
        let remove = remove.clone();
        spawn(async move {
            match writes.remove(&remove).await {
                Ok(()) => on_removed.call(()),
                Err(why) => refused.set(Some(why)),
            }
        });
    };
    let on_declare = move |event: FormEvent| {
        event.prevent_default();
        let Some(writes) = reset_writes.clone() else { return };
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
            p { "data-account-state": "", "{state}" }
            if signs_in && started.read().is_none() {
                button { r#type: "button", "data-sign-in": "", disabled: off, onclick: on_sign_in, "→ Sign in" }
            }
            if let Some(offer) = started.read().clone() {
                div { "data-signing-in": "",
                    a { href: "{offer.url}", target: "_blank", "↗ Open the sign-in page" }
                    if let Some(user_code) = offer.user_code {
                        p { "Enter {user_code} on that page; Tend finishes once it is accepted." }
                    } else {
                        form { onsubmit: on_finish,
                            input { aria_label: "Code from the sign-in page", value: "{code}", oninput: move |event| code.set(event.value()) }
                            button { r#type: "submit", "✓ Finish sign-in" }
                        }
                    }
                }
            }
            ul {
                for reset in resets.read().iter() {
                    li { key: "{reset.window}", "{reset_words(reset)}" }
                }
            }
            details { "data-fold": "",
                summary { "data-tip": "Tell Tend when this account's usage window resets each day", "Declare a daily reset" }
            form { "data-declare-reset": "", onsubmit: on_declare,
                input { aria_label: "Window", disabled: off, value: "{window}", oninput: move |event| window.set(event.value()) }
                input { r#type: "time", aria_label: "Resets at", disabled: off, value: "{at}", oninput: move |event| at.set(event.value()) }
                input { aria_label: "Time zone", disabled: off, value: "{zone}", oninput: move |event| zone.set(event.value()) }
                button { r#type: "submit", disabled: off, "Declare a daily reset" }
            }
            }
            button { r#type: "button", "data-remove-account": "", disabled: off, onclick: on_remove, "✕ Remove" }
            if let Some(why) = refused.read().clone() {
                p { role: "alert", "data-refused": "", "{why}" }
            }
        }
    }
}
