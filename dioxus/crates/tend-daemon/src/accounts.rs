//! Settings › Accounts over D6: the account homes Tend added on this machine, each read with its
//! program's status, added, removed and signed in through the program's own login.

use tend_models::sign_in::{Offer, SignInState, SignIns};
use tend_models::{Account, AddedAccount, Credential, Reset};
use tend_programs::{CredentialName, ProgramName};
use tend_wire::r#gen::types::{
    AccountProgramId, AccountRow, AccountState, AccountsListAnswer, AccountsListAnswerHostsItem, CredentialAvailability, CredentialAvailabilityInput,
    CredentialAvailabilityKind, Exhaustion, SignInStarted, SignInStatus,
};
use tend_wire::next::{Answer, Refusal, RefusalKind};
use tend_world::MachineId;

fn invalid(why: impl Into<String>) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why: why.into() }
}

/// The account `name` of `program` on `machine`, which only this machine's accounts are for now.
/// shortcut: another machine's accounts are refused, until a linked machine's are read over its link.
pub(crate) fn account(here: &MachineId, machine: &str, program: &str, name: &str) -> Result<Account, Refusal> {
    if machine != here.as_str() && machine != "local" {
        return Err(invalid(format!("Accounts on {machine} are added on {machine} itself for now.")));
    }
    let program = ProgramName::parse(program).map_err(|error| invalid(format!("{program} names no program: {error}")))?;
    let name = CredentialName::parse(name).map_err(|_| invalid(format!("The account name {name:?} must be letters, digits, hyphens or underscores.")))?;
    Ok(Account { program, credential: Credential::Home(name) })
}

fn name_of(account: &Account) -> String {
    match &account.credential {
        Credential::Home(name) | Credential::Tag(name) => name.as_str().to_owned(),
        Credential::Own => "own".to_owned(),
    }
}

fn row(added: &AddedAccount, signed_in: Option<bool>) -> Result<AccountRow, Refusal> {
    let program: AccountProgramId = serde_json::from_value(serde_json::json!(added.account.program.as_str()))
        .map_err(|_| invalid(format!("{} keeps no accounts", added.account.program)))?;
    let state = match (added.signed_out, signed_in) {
        (true, _) => AccountState::SignedOut,
        (false, Some(true)) => AccountState::SignedIn,
        (false, _) => AccountState::Unknown,
    };
    let signed_out = Exhaustion { window: "signed_out".to_owned(), until: None, kind: None, reason: None };
    let spent = added.spent.as_ref().map(|mark| Exhaustion {
        window: mark.window.as_str().to_owned(),
        until: mark.until.map(|at| at.to_string()),
        kind: None,
        reason: None,
    });
    Ok(AccountRow {
        program,
        name: name_of(&added.account),
        state,
        availability: added.resets.iter().map(availability).collect(),
        exhausted: if added.signed_out { Some(signed_out) } else { spent },
        next_try: added.next_try.map(|at| at.to_string()),
    })
}

/// This machine's accounts, each signed in or out as its program's status says now.
pub(crate) async fn list(here: &MachineId, sign_ins: &SignIns, models: &tend_models::Models) -> Result<AccountsListAnswer, Refusal> {
    let mut checked = Vec::new();
    for added in models.added() {
        checked.push((added.account.clone(), sign_ins.check(&added.account).await));
    }
    let added = models.added();
    let rows = added.iter().map(|added| row(added, checked.iter().find(|(account, _)| *account == added.account).and_then(|(_, said)| *said)));
    let accounts = rows.collect::<Result<_, _>>()?;
    Ok(AccountsListAnswer { hosts: vec![AccountsListAnswerHostsItem { machine: here.as_str().to_owned(), local: true, accounts }], unreachable: Vec::new() })
}

/// Adds the account, answering its row.
pub(crate) async fn add(sign_ins: &SignIns, models: &tend_models::Models, account: Account) -> Result<AccountRow, Refusal> {
    let Credential::Home(name) = account.credential.clone() else { return Err(invalid("only an account home is added")) };
    if let Answer::Refused(refusal) = sign_ins.add(account.program.clone(), name).await {
        return Err(refusal);
    }
    let added = models.added().into_iter().find(|added| added.account == account).ok_or_else(|| invalid("the account was not kept"))?;
    row(&added, None)
}

fn availability(reset: &Reset) -> CredentialAvailability {
    let (window, at, zone) = reset.words();
    CredentialAvailability { kind: CredentialAvailabilityKind::Scheduled, window, at, zone }
}

/// Declares the account's daily resets, answering its row.
pub(crate) async fn schedule(models: &tend_models::Models, account: &Account, declared: &[CredentialAvailabilityInput]) -> Result<AccountRow, Refusal> {
    let resets = declared.iter().map(|reset| Reset::parse(&reset.window, &reset.at, &reset.zone)).collect::<Result<Vec<_>, _>>().map_err(invalid)?;
    let answer = models.schedule(account, resets).await.map_err(|error| invalid(error.to_string()))?;
    if let Answer::Refused(refusal) = answer {
        return Err(refusal);
    }
    let added = models.added().into_iter().find(|added| added.account == *account).ok_or_else(|| invalid("the account was not kept"))?;
    row(&added, None)
}

pub(crate) async fn remove(sign_ins: &SignIns, account: &Account) -> Result<(), Refusal> {
    match sign_ins.remove(account).await {
        Answer::Refused(refusal) => Err(refusal),
        _ => Ok(()),
    }
}

pub(crate) fn started(offer: Offer) -> SignInStarted {
    SignInStarted { key: offer.key, url: offer.url, user_code: offer.user_code }
}

pub(crate) fn status(state: SignInState) -> SignInStatus {
    match state {
        SignInState::Pending => SignInStatus::Pending {},
        SignInState::Checking { start_over } => SignInStatus::Checking { start_over },
        SignInState::SignedIn => SignInStatus::SignedIn {},
        SignInState::Failed(detail) => SignInStatus::Failed { detail },
    }
}
