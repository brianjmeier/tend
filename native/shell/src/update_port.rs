use crate::door::{self, Called, Door};
use crate::updater::Asked;
use std::time::Duration;

pub const PORT_BOUND: Duration = Duration::from_secs(25 * 60);

const SDK_REVIEW: &str = "Ask Home to review these files against the new SDK, then try the update again.";

#[derive(Debug, PartialEq, Eq)]
pub enum Ported {
    Again,
    Stays(String),
}

pub fn ports(asked: Asked, refusal: &str) -> bool {
    asked == Asked::Person && refusal.trim_end().ends_with(SDK_REVIEW)
}

pub fn ported_of(called: Option<Called>) -> Ported {
    let Some(called) = called else {
        return Ported::Stays("Tend's local agent did not finish porting your folder in time.".into());
    };
    let Called::Answered { status, body } = called else {
        return Ported::Stays("Tend could not ask its daemon to port your folder.".into());
    };
    let answer: serde_json::Value = serde_json::from_str(&body).unwrap_or_default();
    if status == 200 {
        let done = &answer["done"];
        if done.get("ported").is_some() || done.get("fits").is_some() {
            return Ported::Again;
        }
        if let Some(asked) = done["asked"].as_str() {
            return Ported::Stays(asked.into());
        }
    }
    let why = answer["error"]["why"].as_str().or_else(|| answer["refusal"]["why"].as_str()).unwrap_or("no reason was given");
    Ported::Stays(format!("Tend could not port your folder: {why}."))
}

pub async fn port(door: &Door, build: &str) -> Ported {
    let body = serde_json::json!({ "build": build }).to_string();
    ported_of(tokio::time::timeout(PORT_BOUND, door::call(door, "updates.port", body)).await.ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answered(status: u16, body: &str) -> Option<Called> {
        Some(Called::Answered { status, body: body.into() })
    }

    #[test]
    fn only_a_persons_refusal_ending_in_the_sdk_review_sentence_is_handed_to_the_porting_agent() {
        let review = format!("the code in /f has type errors: x. {SDK_REVIEW}\n");
        assert!(ports(Asked::Person, &review));
        assert!(!ports(Asked::Person, "It needs 1 MiB of free disk space and 0 MiB are free."));
        assert!(!ports(Asked::Schedule, &review), "an automatic update starts no agent in the folder");
    }

    #[test]
    fn a_ported_or_already_fitting_folder_is_staged_again_and_anything_else_keeps_the_refusal_with_its_reason() {
        assert_eq!(ported_of(answered(200, r#"{"kind":"done","done":{"ported":{"commit":"abc","changed":["a.ts"]}}}"#)), Ported::Again);
        assert_eq!(ported_of(answered(200, r#"{"kind":"done","done":{"fits":"clean"}}"#)), Ported::Again);
        assert_eq!(ported_of(answered(200, r#"{"kind":"done","done":{"asked":"Tend could not port /f."}}"#)), Ported::Stays("Tend could not port /f.".into()));
        assert_eq!(ported_of(answered(410, r#"{"error":{"kind":"gone","why":"build 1 is not staged"}}"#)), Ported::Stays("Tend could not port your folder: build 1 is not staged.".into()));
        assert!(matches!(ported_of(Some(Called::Unreachable)), Ported::Stays(_)));
        assert!(matches!(ported_of(None), Ported::Stays(_)));
    }
}
