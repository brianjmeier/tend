use serde::Serialize;

use crate::update_stager::RunningBuildFailure;

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Builds {
    Same { build: String },
    Differ { window: String, daemon: String },
    Behind { window: String, data: String },
    Unknown { why: String },
}

pub fn builds_of(window: Result<&str, &str>, behind: Option<String>, daemon: impl FnOnce() -> Result<String, RunningBuildFailure>) -> Builds {
    if let (Ok(window), Some(data)) = (window, behind) {
        return Builds::Behind { window: window.to_owned(), data };
    }
    match (window, daemon()) {
        (Err(why), _) => Builds::Unknown { why: why.to_owned() },
        (Ok(_), Err(failure)) => Builds::Unknown { why: failure.to_string() },
        (Ok(window), Ok(daemon)) if window == daemon => Builds::Same { build: daemon },
        (Ok(window), Ok(daemon)) => Builds::Differ { window: window.to_owned(), daemon },
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "a test stops at the line whose setup failed")]
mod tests {
    use super::*;

    #[test]
    fn the_window_and_the_daemon_are_the_same_build_only_when_their_names_are_equal() {
        assert_eq!(builds_of(Ok("0.1.1+aaaaaaaaaaaa"), None, || Ok("0.1.1+aaaaaaaaaaaa".into())), Builds::Same { build: "0.1.1+aaaaaaaaaaaa".into() });
        assert_eq!(
            builds_of(Ok("0.1.1+aaaaaaaaaaaa"), None, || Ok("0.1.1+bbbbbbbbbbbb".into())),
            Builds::Differ { window: "0.1.1+aaaaaaaaaaaa".into(), daemon: "0.1.1+bbbbbbbbbbbb".into() }
        );
        assert_eq!(builds_of(Err("The window names no build."), None, || Ok("0.1.1+bbbbbbbbbbbb".into())), Builds::Unknown { why: "The window names no build.".into() });
        assert_eq!(
            builds_of(Ok("0.1.1+aaaaaaaaaaaa"), None, || Err(RunningBuildFailure::Status(503))),
            Builds::Unknown { why: "The running daemon's health read failed: status 503.".into() }
        );
        assert_eq!(
            serde_json::to_value(builds_of(Ok("0.0.22+a"), Some("0.0.24+b".into()), || panic!("no daemon runs on newer data"))).unwrap(),
            serde_json::json!({ "kind": "behind", "window": "0.0.22+a", "data": "0.0.24+b" })
        );
        let wire = serde_json::to_value(builds_of(Ok("a"), None, || Ok("b".into()))).unwrap();
        assert_eq!(wire, serde_json::json!({ "kind": "differ", "window": "a", "daemon": "b" }));
    }
}
