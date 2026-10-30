use std::path::{Path, PathBuf};

use tend_terminal::{Bytes, Command, PaneFault, PaneId, PaneSpec, Terminal};
use tend_world::{Exit, FakeWorld, Output, Script, World};

use crate::{Zellij, wrapper};

const SECRET: &str = "a-session-credential";
const SOCKETS: &str = "/tmp/tend-zellij-501";

fn zellij_on(fake: &FakeWorld) -> Zellij {
    Zellij::on(fake.world.clone(), vec![("ZELLIJ_SOCKET_DIR".to_owned(), SOCKETS.to_owned())], PathBuf::from("/tmp/tend-zellij-env-501"))
}

fn says(fake: &FakeWorld, code: i32, stdout: &str, stderr: &str) {
    let output = Output { exit: Exit::Code(code), stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::from(stderr.to_owned()) };
    fake.processes.script("zellij", Script::Ends(output));
}

fn spec() -> PaneSpec {
    let mut command = Command::new("/usr/local/bin/pi", "/work").args(["--mode", "rpc"]);
    command.env = vec![("TEND_SESSION_TOKEN".to_owned(), SECRET.to_owned())];
    PaneSpec { name: "Fix the build".to_owned(), command }
}

fn after(args: &[String], flag: &str) -> String {
    args.windows(2).find(|pair| pair[0] == flag).map(|pair| pair[1].clone()).unwrap_or_else(|| panic!("no {flag} in {args:?}"))
}

#[tokio::test]
async fn a_pane_opens_as_a_background_session_running_its_program_whose_environment_never_reaches_the_layout() {
    let fake = World::fake();
    says(&fake, 0, "", "");
    let pane = zellij_on(&fake).open(spec()).await.unwrap();
    let created = fake.processes.ran().pop().unwrap();
    assert_eq!(created.args[2..], ["attach".to_owned(), "--create-background".to_owned(), pane.as_str().to_owned()]);
    assert!(created.env.contains(&("ZELLIJ_SOCKET_DIR".to_owned(), SOCKETS.to_owned())), "the same sockets as today's TS, so its panes can be taken over");
    let layout = after(&created.args, "--layout-string");
    assert!(!layout.contains(SECRET) && !created.args.iter().any(|arg| arg.contains(SECRET)), "ps shows arguments to every user");
    let wrapper_at = format!("/tmp/tend-zellij-env-501/{}.sh", pane.as_str());
    assert!(layout.contains(r#"command="/bin/sh""#) && layout.contains(&format!(r#"args "{wrapper_at}" "/usr/local/bin/pi" "--mode" "rpc""#)), "{layout}");
    assert!(layout.contains(r#"cwd="/work""#) && layout.contains(r#"name="Fix the build""#), "{layout}");
    let written = fake.world.files.read(Path::new(&wrapper_at)).await.unwrap();
    assert!(String::from_utf8_lossy(&written).contains(SECRET));
}

#[tokio::test]
async fn zellij_runs_on_the_daemons_path_and_home_as_the_world_reads_them_and_nothing_else_of_its_environment() {
    let fake = World::fake();
    fake.env.set("PATH", "/opt/bin:/usr/bin");
    fake.env.set("HOME", "/Users/someone");
    fake.env.set("ANTHROPIC_API_KEY", SECRET);
    says(&fake, 0, "", "");
    crate::terminal(fake.world.clone()).open(spec()).await.unwrap();
    let env = fake.processes.ran().pop().unwrap().env;
    let names: Vec<&str> = env.iter().map(|(key, _)| key.as_str()).collect();
    assert_eq!(names, ["PATH", "HOME", "ZELLIJ_SOCKET_DIR"]);
    assert_eq!((env[0].1.as_str(), env[1].1.as_str()), ("/opt/bin:/usr/bin", "/Users/someone"));
}

#[tokio::test]
async fn a_pane_without_an_environment_runs_its_program_directly() {
    let fake = World::fake();
    says(&fake, 0, "", "");
    let mut bare = spec();
    bare.command.env.clear();
    zellij_on(&fake).open(bare).await.unwrap();
    let layout = after(&fake.processes.ran().pop().unwrap().args, "--layout-string");
    assert!(layout.contains(r#"command="/usr/local/bin/pi""#) && layout.contains(r#"args "--mode" "rpc""#), "{layout}");
}

#[tokio::test]
async fn a_pane_zellij_will_not_open_is_unavailable_in_its_words_and_leaves_nothing_behind() {
    let fake = World::fake();
    says(&fake, 1, "", "layout error: unknown node");
    let refused = zellij_on(&fake).open(spec()).await;
    assert!(matches!(&refused, Err(PaneFault::Unavailable(words)) if words.contains("layout error")), "{refused:?}");
    let actions: Vec<String> = fake.processes.ran().iter().skip(1).map(|ran| ran.args[0].clone()).collect();
    assert_eq!(actions, ["kill-session", "delete-session"]);
    assert!(fake.world.files.list(Path::new("/tmp/tend-zellij-env-501")).await.unwrap_or_default().is_empty());
}

#[tokio::test]
async fn a_pane_never_opened_or_whose_session_exited_cannot_be_attached() {
    let fake = World::fake();
    let zellij = zellij_on(&fake);
    says(&fake, 1, "", "No active zellij sessions found.");
    let never = PaneId::parse("never-opened").unwrap();
    assert!(matches!(zellij.attach(&never).await, Err(PaneFault::Gone(_))));
    says(&fake, 0, "id-1 [Created 2h ago] (EXITED - attach to resurrect)\nother [Created 1m ago]\n", "");
    assert!(matches!(zellij.attach(&PaneId::parse("id-1").unwrap()).await, Err(PaneFault::Gone(_))));
    says(&fake, 2, "", "cannot reach the socket folder");
    assert!(matches!(zellij.attach(&never).await, Err(PaneFault::Unavailable(_))));
}

#[tokio::test]
async fn a_closed_pane_has_its_session_killed_and_deleted_and_its_environment_removed() {
    let fake = World::fake();
    says(&fake, 0, "", "");
    let zellij = zellij_on(&fake);
    let pane = zellij.open(spec()).await.unwrap();
    zellij.close(&pane).await.unwrap();
    let actions: Vec<(String, String)> = fake.processes.ran().iter().skip(1).take(2).map(|ran| (ran.args[0].clone(), ran.args[1].clone())).collect();
    assert_eq!(actions, [("kill-session".to_owned(), pane.as_str().to_owned()), ("delete-session".to_owned(), pane.as_str().to_owned())]);
    assert!(fake.world.files.read(Path::new(&format!("/tmp/tend-zellij-env-501/{}.sh", pane.as_str()))).await.is_err());
}

#[tokio::test]
async fn closing_a_pane_already_gone_answers_ok_whatever_kill_and_delete_said() {
    let fake = World::fake();
    let zellij = zellij_on(&fake);
    says(&fake, 1, "", "No active zellij sessions found.");
    assert_eq!(zellij.close(&PaneId::parse("never-opened").unwrap()).await, Ok(()));
}

#[tokio::test]
async fn closing_a_pane_zellij_cannot_be_reached_for_or_still_runs_is_unavailable() {
    let fake = World::fake();
    let zellij = zellij_on(&fake);
    let pane = PaneId::parse("id-1").unwrap();
    let unreachable = zellij.close(&pane).await;
    assert!(matches!(&unreachable, Err(PaneFault::Unavailable(words)) if words.contains("no program at")), "{unreachable:?}");
    says(&fake, 0, "id-1 [Created 2h ago]\n", "");
    assert!(matches!(zellij.close(&pane).await, Err(PaneFault::Unavailable(_))));
}

#[test]
fn the_wrapper_sets_each_value_exactly_and_refuses_a_name_a_shell_cannot_carry() {
    let tricky = "it's $HOME and `ls` \"quoted\"";
    let script = wrapper(&[("TRICKY".to_owned(), tricky.to_owned())]).unwrap();
    let folder = std::env::temp_dir().join(format!("tend-zellij-wrapper-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    let at = folder.join("wrapper.sh");
    std::fs::write(&at, script).unwrap();
    let ran = std::process::Command::new("/bin/sh").arg(&at).args(["/usr/bin/printenv", "TRICKY"]).output().unwrap();
    std::fs::remove_dir_all(&folder).unwrap();
    assert_eq!(String::from_utf8_lossy(&ran.stdout), format!("{tricky}\n"));
    assert!(matches!(wrapper(&[("NOT A NAME".to_owned(), "x".to_owned())]), Err(PaneFault::Unavailable(_))));
}
