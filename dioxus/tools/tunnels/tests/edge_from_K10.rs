//! K10's edge into T10: the tunnel tools run on the `Cx` the runtime hands them, spawn only through
//! that `Cx`'s world, and refuse what they cannot do before anything runs, never by panicking.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::str::FromStr;

use futures::FutureExt;
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Exit, Output, Script};
use tend_sdk::{Answer, Cx, Hand, RefusalKind};

fn parse<T: FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap()
}

fn garden() -> (Garden, Cx) {
    let tunnels = fixture::scarf("tunnels", &["tunnel", "closeTunnel", "tunnels.list"], Vec::new());
    let garden = Garden::new(vec![tool_tunnels::toolset()], vec![tunnels]);
    let cx = garden.wear_as(&parse("tunnels"), Hand::Person).unwrap();
    (garden, cx)
}

fn up(stdout: &'static str) -> Script {
    Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from_static(stdout.as_bytes()), stderr: Bytes::new() })
}

#[test]
fn an_unset_host_is_refused_invalid_naming_it_and_nothing_runs() {
    let (garden, cx) = garden();
    garden.choose(parse("tunnels.user"), json!("brian"));

    let answer = cx.call(&parse("tunnel"), json!({ "port": 3000 })).now_or_never().expect("a refusal answers at once");

    let Answer::Refused(refusal) = answer else { panic!("tunnel answered {answer:?}") };
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("tunnels.host"), "{}", refusal.why);
    assert!(garden.world().processes.ran().is_empty());
}

#[test]
fn a_port_outside_the_unprivileged_range_is_refused_before_anything_runs() {
    let (garden, cx) = garden();
    garden.choose(parse("tunnels.host"), json!("devbox"));
    garden.choose(parse("tunnels.user"), json!("brian"));
    garden.world().processes.script("tunnel", up("up (PID 42)\n"));

    for port in [80, 70000] {
        let answer = cx.call(&parse("tunnel"), json!({ "port": port })).now_or_never().expect("a refusal answers at once");
        assert!(matches!(&answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid), "port {port}: {answer:?}");
    }
    assert!(garden.world().processes.ran().is_empty());
}

#[test]
fn a_tunnel_runs_its_script_through_the_world_it_is_handed() {
    let (garden, cx) = garden();
    garden.choose(parse("tunnels.host"), json!("devbox"));
    garden.choose(parse("tunnels.user"), json!("brian"));
    garden.world().processes.script("tunnel", up("up (PID 42)\n"));

    let answer = cx.call(&parse("tunnel"), json!({ "port": 3000 })).now_or_never().expect("a scripted open answers at once");

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    let ran = garden.world().processes.ran();
    assert_eq!(ran.len(), 1, "{ran:?}");
    assert_eq!(ran[0].program, std::path::PathBuf::from("tunnel"));
    assert!(ran[0].env.contains(&("WORK_HOST".to_owned(), "devbox".to_owned())), "{:?}", ran[0].env);
}
