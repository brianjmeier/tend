//! The person's PR rulings (KI-18): declared settings the verbs and the gates read, each shown in
//! Home's settings like any other.

use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tend_sdk::wire::Control;
use tend_sdk::{Answer, Cx, SettingDecl, SettingId};

/// The rulings as the person set them, or their declared defaults.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rulings {
    /// The repositories (`owner/name`) whose PRs Tend's verbs touch; any other is refused.
    pub repositories: Vec<String>,
    /// The bots whose formal reviews and inline threads count as review feedback.
    pub review_bots: Vec<String>,
    /// The branch PRs land on; a PR on any other base is stacked.
    pub trunk: String,
    /// The reviewer rule: logins an agent may request as reviewers without asking.
    pub reviewers: Vec<String>,
    /// The comment `pr.resolve_bot` posts to ask the review bot to resolve its threads.
    pub bot_nudge: String,
}

const REPOSITORIES: &str = "github.repositories";
const REVIEW_BOTS: &str = "github.review_bots";
const TRUNK: &str = "github.trunk";
const REVIEWERS: &str = "github.reviewers";
const BOT_NUDGE: &str = "github.bot_nudge";

fn id(name: &str) -> SettingId {
    SettingId::parse(name).unwrap_or_else(|error| unreachable!("{error}"))
}

pub(crate) fn settings() -> Vec<SettingDecl> {
    let decl = |name: &str, label: &str, default: Value, control: Control| SettingDecl { id: id(name), label: label.to_owned(), default, control };
    vec![
        decl(REPOSITORIES, "Repositories whose PRs Tend works on (owner/name)", json!([]), Control::Json),
        decl(REVIEW_BOTS, "Bots whose reviews and threads count as feedback", json!(["coderabbitai"]), Control::Json),
        decl(TRUNK, "The branch PRs land on", json!("main"), Control::Text),
        decl(REVIEWERS, "Reviewers an agent may request without asking", json!([]), Control::Json),
        decl(BOT_NUDGE, "The comment that asks the review bot to resolve its threads", json!("@coderabbitai resolve"), Control::Text),
    ]
}

impl Rulings {
    /// The rulings `cx` sees now.
    ///
    /// # Errors
    ///
    /// `Invalid`, naming the setting, when the person's choice does not read as that ruling.
    pub fn read(cx: &Cx) -> Result<Rulings, Answer> {
        fn read<T: DeserializeOwned>(cx: &Cx, name: &str) -> Result<T, Answer> {
            cx.setting(&id(name)).map_err(Answer::Refused)
        }
        Ok(Rulings {
            repositories: read(cx, REPOSITORIES)?,
            review_bots: read(cx, REVIEW_BOTS)?,
            trunk: read(cx, TRUNK)?,
            reviewers: read(cx, REVIEWERS)?,
            bot_nudge: read(cx, BOT_NUDGE)?,
        })
    }
}
