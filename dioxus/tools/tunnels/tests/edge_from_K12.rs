//! K12's edge into T10 `tunnels`: what S8 `builder` needs when it wears `tunnel` and
//! `closeTunnel`. A builder opens a port to its work host, learns why it failed when it does, and
//! closes it again; a bad port or a missing host is refused before anything runs.

use futures::executor::block_on;
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Exit, Output, Script};
use tend_sdk::{Answer, Cx, RefusalKind, ScarfId, SettingId, ToolId};

const BUILDER: ScarfId = ScarfId::from_static("builder");
const TUNNEL: ToolId = ToolId::from_static("tunnel");
const CLOSE: ToolId = ToolId::from_static("closeTunnel");
const HOST: SettingId = SettingId::from_static("tunnels.host");
const USER: SettingId = SettingId::from_static("tunnels.user");

fn builder() -> (Garden, Cx) {
    let garden = Garden::new(vec![tool_tunnels::toolset()], vec![fixture::scarf("builder", &["tunnel", "closeTunnel"], vec![])]);
    let cx = garden.wear(&BUILDER).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    (garden, cx)
}

fn with_host(garden: &Garden) {
    garden.choose(HOST, json!("work.example"));
    garden.choose(USER, json!("builder"));
}

fn script(garden: &Garden, code: i32, stdout: &'static str, stderr: &'static str) {
    let output = Output { exit: Exit::Code(code), stdout: Bytes::from_static(stdout.as_bytes()), stderr: Bytes::from_static(stderr.as_bytes()) };
    garden.world().processes.script("tunnel", Script::Ends(output));
}

#[test]
fn edge_tunnels_open_hands_the_script_the_work_host_and_answers_done() {
    let (garden, cx) = builder();
    with_host(&garden);
    script(&garden, 0, "tunnel 5432 up (PID 4242)\n", "");

    let answer = block_on(cx.call(&TUNNEL, json!({ "port": 5432 })));

    assert!(matches!(answer, Answer::Done(_)), "an open tunnel answers done: {answer:?}");
    let ran = garden.world().processes.ran();
    assert_eq!(ran.len(), 1, "one run of the tunnel script");
    let env = &ran[0].env;
    assert!(env.contains(&("WORK_HOST".to_owned(), "work.example".to_owned())), "{env:?}");
    assert!(env.contains(&("WORK_USER".to_owned(), "builder".to_owned())), "{env:?}");
    assert!(ran[0].args.iter().any(|arg| arg == "5432"), "the script is told the port: {:?}", ran[0].args);
}

#[test]
fn edge_tunnels_a_port_out_of_range_is_refused_before_anything_runs() {
    let (garden, cx) = builder();
    with_host(&garden);
    for port in [80, 1023, 65536] {
        let answer = block_on(cx.call(&TUNNEL, json!({ "port": port })));
        assert!(matches!(&answer, Answer::Refused(r) if r.kind == RefusalKind::Invalid), "port {port}: {answer:?}");
    }
    assert!(garden.world().processes.ran().is_empty(), "nothing ran");
}

#[test]
fn edge_tunnels_an_unset_host_is_refused_naming_the_setting_and_nothing_runs() {
    let (garden, cx) = builder();
    let answer = block_on(cx.call(&TUNNEL, json!({ "port": 5432 })));
    let Answer::Refused(refusal) = answer else { panic!("an unset host is refused") };
    assert!(refusal.why.contains("tunnels.host"), "the refusal names the setting: {}", refusal.why);
    assert!(garden.world().processes.ran().is_empty(), "nothing ran");
}

#[test]
fn edge_tunnels_a_failed_open_is_refused_with_the_scripts_words() {
    let (garden, cx) = builder();
    with_host(&garden);
    script(&garden, 1, "", "bind: address already in use\n");

    let answer = block_on(cx.call(&TUNNEL, json!({ "port": 5432 })));

    let Answer::Refused(refusal) = answer else { panic!("a failed open is refused") };
    assert!(refusal.why.contains("address already in use"), "the builder learns why: {}", refusal.why);
}

#[test]
fn edge_tunnels_closing_a_port_with_no_tunnel_is_done() {
    let (garden, cx) = builder();
    with_host(&garden);
    script(&garden, 1, "No tunnel on 5432\n", "");

    let answer = block_on(cx.call(&CLOSE, json!({ "port": 5432 })));

    assert!(matches!(answer, Answer::Done(_)), "closing twice is not a failure: {answer:?}");
}
