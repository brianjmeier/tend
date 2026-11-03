//! The tunnel tools over a scripted tunnel script.

use std::path::Path;

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Exit, Output, Script};
use tend_sdk::{Answer, Cx, RefusalKind, ToolId};

fn id<T: std::str::FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap_or_else(|error| panic!("{error:?}"))
}

fn ends(code: i32, stdout: &str, stderr: &str) -> Script {
    Script::Ends(Output { exit: Exit::Code(code), stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::from(stderr.to_owned()) })
}

fn garden() -> (Garden, Cx) {
    let garden = Garden::new(vec![tool_tunnels::toolset()], vec![fixture::scarf("builder", &["tunnel", "closeTunnel", "tunnels.list"], Vec::new())]);
    garden.choose(id("tunnels.host"), json!("devbox"));
    garden.choose(id("tunnels.user"), json!("brian"));
    let cx = garden.wear(&id("builder")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    (garden, cx)
}

fn call(cx: &Cx, tool: &str, input: Value) -> Answer {
    block_on(cx.call(&id::<ToolId>(tool), input))
}

fn refusal(answer: Answer) -> tend_sdk::Refusal {
    match answer {
        Answer::Refused(refusal) => refusal,
        other => panic!("expected a refusal, got {other:?}"),
    }
}

#[test]
fn a_tunnel_that_comes_up_answers_its_local_url() {
    let (garden, cx) = garden();
    garden.world().processes.script("tunnel", ends(0, "Tunnel :3000 up (PID 4242)\n", ""));
    let Answer::Done(done) = call(&cx, "tunnel", json!({ "port": 3000 })) else { panic!("the tunnel did not open") };
    assert_eq!(done.fields()["url"], "http://localhost:3000");
    let ran = garden.world().processes.ran();
    assert_eq!(ran[0].args, vec!["3000"]);
    assert!(ran[0].env.contains(&("WORK_HOST".to_owned(), "devbox".to_owned())) && ran[0].env.contains(&("WORK_USER".to_owned(), "brian".to_owned())));
}

#[test]
fn a_tunnel_that_does_not_come_up_is_refused_with_what_the_script_said() {
    let (garden, cx) = garden();
    garden.world().processes.script("tunnel", ends(0, "", "ERROR: (gcloud.compute.start-iap-tunnel) Reauthentication required"));
    let refused = refusal(call(&cx, "tunnel", json!({ "port": 3000 })));
    assert_eq!(refused.kind, RefusalKind::Unreachable);
    assert!(refused.why.contains(":3000 did not come up") && refused.why.contains("Reauthentication required"), "{}", refused.why);
}

#[test]
fn a_port_outside_1024_to_65535_is_refused_before_anything_runs() {
    let (garden, cx) = garden();
    for port in [json!(80), json!(70000), json!("3000")] {
        assert_eq!(refusal(call(&cx, "tunnel", json!({ "port": port }))).kind, RefusalKind::Invalid);
    }
    assert!(garden.world().processes.ran().is_empty());
}

#[test]
fn without_the_remote_host_set_nothing_runs_and_the_refusal_names_the_setting() {
    let (garden, cx) = garden();
    garden.choose(id("tunnels.host"), Value::Null);
    let refused = refusal(call(&cx, "tunnel", json!({ "port": 3000 })));
    assert!(refused.why.contains("tunnels.host"), "{}", refused.why);
    assert!(garden.world().processes.ran().is_empty());
}

#[test]
fn without_the_remote_host_set_no_tunnel_is_up_and_nothing_runs() {
    let (garden, cx) = garden();
    garden.choose(id("tunnels.host"), Value::Null);

    let Answer::Done(done) = call(&cx, "tunnels.list", json!({})) else { panic!("the list failed") };

    assert_eq!(done.fields()["tunnels"], json!([]));
    assert!(garden.world().processes.ran().is_empty());
}

#[test]
fn closing_a_port_with_no_tunnel_is_already_done() {
    let (garden, cx) = garden();
    garden.world().processes.script("tunnel", ends(1, "No tunnel on :3000\n", ""));
    assert!(matches!(call(&cx, "closeTunnel", json!({ "port": 3000 })), Answer::Done(_)));
    garden.world().processes.script("tunnel", ends(1, "", "kill: permission denied"));
    assert!(refusal(call(&cx, "closeTunnel", json!({ "port": 3000 }))).why.contains("permission denied"));
}

#[test]
fn the_list_names_every_tunnel_that_is_up_by_port() {
    let (garden, cx) = garden();
    garden.world().processes.script("tunnel", ends(0, "  :5173 PID 9\nTunnels:\n  :3000 PID 12\n", ""));
    let Answer::Done(done) = call(&cx, "tunnels.list", json!({})) else { panic!("the list failed") };
    assert_eq!(
        done.fields()["tunnels"],
        json!([
            { "port": 3000, "pid": 12, "url": "http://localhost:3000", "by": null },
            { "port": 5173, "pid": 9, "url": "http://localhost:5173", "by": null }
        ])
    );
}

#[test]
fn the_list_names_the_session_that_opened_each_tunnel_until_it_is_closed() {
    let (garden, cx) = garden();
    let processes = &garden.world().processes;
    processes.script_args("tunnel", ["3000"], ends(0, "Tunnel :3000 up (PID 4242)\n", ""));
    processes.script_args("tunnel", ["stop"], ends(0, "", ""));
    processes.script_args("tunnel", ["ls"], ends(0, ":3000 PID 4242\n:4000 PID 4343\n", ""));
    call(&cx, "tunnel", json!({ "port": 3000 }));
    let listed = |cx: &Cx| match call(cx, "tunnels.list", json!({})) {
        Answer::Done(done) => done.fields()["tunnels"].clone(),
        other => panic!("{other:?}"),
    };
    let tend_sdk::Hand::Session(opener) = cx.caller().who.clone() else { panic!("a worn scarf is a session") };
    let up = listed(&cx);
    assert_eq!(up[0]["by"], opener.as_str());
    assert_eq!(up[1]["by"], Value::Null, "a tunnel opened outside Tend names nobody");
    call(&cx, "closeTunnel", json!({ "port": 3000 }));
    assert_eq!(listed(&cx)[0]["by"], Value::Null, "a closed tunnel's opener is forgotten");
}

// traces: T10 not "The mailbox file and its ssh drain"
#[test]
fn an_agents_tunnel_runs_the_script_at_once_and_leaves_no_mailbox_for_a_drain() {
    let (garden, cx) = garden();
    garden.world().processes.script("tunnel", ends(0, "Tunnel :3000 up (PID 4242)\n", ""));
    assert!(matches!(call(&cx, "tunnel", json!({ "port": 3000 })), Answer::Done(_)));
    let ran = garden.world().processes.ran();
    assert_eq!(ran.len(), 1);
    assert_eq!(ran[0].program, Path::new("tunnel"));
    assert!(block_on(garden.world().world.files.list(Path::new("/"))).is_err(), "a tunnel call wrote a file");
}
