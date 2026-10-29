#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::{Value, json};
use tend_wire::Procedure;
use tend_wire::r#gen::types::Health;
use tend_wire::r#gen::{self, Visit, permissions, sessions};

fn crate_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn rust_files(dir: &Path) -> BTreeMap<String, String> {
    std::fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|extension| extension == "rs"))
        .map(|path| (path.file_name().unwrap().to_string_lossy().into_owned(), std::fs::read_to_string(&path).unwrap()))
        .collect()
}

#[test]
fn the_generated_wire_is_what_the_ts_wire_generates_today() {
    let out = tempfile::tempdir().unwrap();
    let status = Command::new("bun")
        .arg(crate_dir().join("src/gen/write-gen.ts"))
        .arg(out.path())
        .status()
        .expect("bun is not on PATH; run through `nix develop --command`");
    assert!(status.success());
    let (committed, written) = (rust_files(&crate_dir().join("src/gen")), rust_files(out.path()));
    let drifted: BTreeSet<&String> = committed.keys().chain(written.keys()).filter(|name| committed.get(*name) != written.get(*name)).collect();
    assert!(drifted.is_empty(), "src/gen drifted from the TS wire in {drifted:?}: rerun write-gen.ts into src/gen");
}

struct Names(Vec<&'static str>);

impl Visit for Names {
    fn visit<P: Procedure>(&mut self) {
        self.0.push(P::NAME);
    }
}

#[test]
fn every_procedure_has_its_own_name() {
    let mut names = Names(Vec::new());
    r#gen::each(&mut names);
    let unique: BTreeSet<&str> = names.0.iter().copied().collect();
    assert_eq!(unique.len(), names.0.len());
    assert!(unique.contains("sessions.openAsks") && unique.contains("sessions.transcript"), "{unique:?}");
}

struct TakesStray(Vec<&'static str>);

impl Visit for TakesStray {
    fn visit<P: Procedure>(&mut self) {
        let refused = serde_json::from_str::<P::Input>(r#"{"zzStray": 1}"#).is_err_and(|error| error.to_string().contains("unknown field `zzStray`"));
        if !refused {
            self.0.push(P::NAME);
        }
    }
}

// traces: C1 not "KI-28"
#[test]
fn every_procedure_input_refuses_a_field_it_does_not_name() {
    let mut taking = TakesStray(Vec::new());
    r#gen::each(&mut taking);
    assert_eq!(taking.0, Vec::<&str>::new());
}

// traces: C1 not "KI-28"
#[test]
fn a_nested_input_object_refuses_a_field_it_does_not_name() {
    let spawn = |conversation: Value| json!({"stationId": "chats", "displayName": "c", "conversation": conversation});
    assert!(serde_json::from_value::<<sessions::Spawn as Procedure>::Input>(spawn(json!({"prompt": "hi", "keepAlive": false}))).is_ok());
    let error = serde_json::from_value::<<sessions::Spawn as Procedure>::Input>(spawn(json!({"prompt": "hi", "keepAlive": false, "zzStray": 1}))).unwrap_err();
    assert!(error.to_string().contains("unknown field `zzStray`"), "{error}");
}

#[test]
fn the_hook_asks_the_gate_with_todays_call_and_reads_each_verdict() {
    for cwd in [json!("/work/tend"), Value::Null] {
        let call = json!({"door": "claude-code", "tool": "Bash", "input": {"command": "rm -rf /work/tend"}, "cwd": cwd});
        let input: <permissions::Judge as Procedure>::Input = serde_json::from_value(call.clone()).unwrap();
        assert_eq!(serde_json::to_value(&input).unwrap(), call);
    }
    for verdict in ["allowed", "refused", "unavailable", "pending"] {
        let judged = json!({"verdict": verdict, "reason": "checker", "text": "Removing the whole checkout needs a person's yes.", "stopsTurn": false});
        let answer: <permissions::Judge as Procedure>::Output = serde_json::from_value(judged.clone()).unwrap();
        assert_eq!(serde_json::to_value(&answer).unwrap(), judged);
    }
    assert_eq!(permissions::Judge::NAME, "permissions.judge");
}

#[test]
fn an_input_sends_only_the_fields_it_sets() {
    let input: <sessions::Transcript as Procedure>::Input = serde_json::from_value(json!({"id": "s1", "read": "older", "cursor": "c"})).unwrap();
    assert_eq!(serde_json::to_value(&input).unwrap(), json!({"id": "s1", "read": "older", "cursor": "c"}));
}

#[test]
fn an_optional_nullable_answer_field_keeps_absent_null_and_a_value_apart() {
    for (wire, line) in [(json!({}), None), (json!({"statusLine": null}), Some(None)), (json!({"statusLine": "ready"}), Some(Some("ready".to_owned())))] {
        let answer: <sessions::Transcript as Procedure>::Output = serde_json::from_value(wire.clone()).unwrap();
        assert_eq!(answer.status_line, line);
        assert_eq!(serde_json::to_value(&answer).unwrap(), wire);
    }
}

fn health_cases() -> Vec<Value> {
    let cases: Value = serde_json::from_slice(&std::fs::read(crate_dir().join("fixtures/health-cases.json")).unwrap()).unwrap();
    cases["cases"].as_array().unwrap().iter().map(|case| case["health"].clone()).collect()
}

// traces: C1 keep "health answer is a generated wire shape"
#[test]
fn every_health_case_decodes_as_the_generated_health_answer() {
    let cases = health_cases();
    assert!(!cases.is_empty());
    for case in cases {
        let health: Health = serde_json::from_value(case.clone()).unwrap();
        assert_eq!(Some(health.build_id.as_str()), case["buildId"].as_str());
        assert_eq!(health.artifact_generation.as_deref(), case["artifactGeneration"].as_str());
        assert_eq!(serde_json::to_value(&health).unwrap(), case);
    }
}

// traces: C1 keep "health answer is a generated wire shape"
// traces: C1 not "KI-28"
#[test]
fn the_health_answer_refuses_a_field_the_daemon_does_not_send() {
    let mut case = health_cases().remove(0);
    case["zzStray"] = json!(true);
    let error = serde_json::from_value::<Health>(case).unwrap_err();
    assert!(error.to_string().contains("unknown field `zzStray`"), "{error}");
}
