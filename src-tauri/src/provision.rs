use std::{path::Path, time::Duration};

use serde::Serialize;

/// How long verify-health probes the freshly started daemon before giving up,
/// and the gap between probes. The runner's `sleep` is injected so tests drive
/// this without real time.
const VERIFY_HEALTH_MAX_PROBES: u32 = 10;
const VERIFY_HEALTH_PROBE_INTERVAL: Duration = Duration::from_millis(500);

const CREATE_ROOT_SCRIPT: &str = "mkdir -p ~/.tend/bin ~/.tend/contexts";
const PUSH_BINARY_SCRIPT: &str = "cat > ~/.tend/bin/tend-daemon.new && chmod +x ~/.tend/bin/tend-daemon.new && mv ~/.tend/bin/tend-daemon.new ~/.tend/bin/tend-daemon";
/// Start the remote daemon only when its socket lock holds no live pid, and
/// never kill anything. The script deliberately contains NO single quotes so
/// the single-quote wrapping in `remote_shell_arguments` stays sound; `$HOME`
/// and the lock pid stay double-quoted for the remote shell to expand.
pub(crate) const START_DAEMON_SCRIPT: &str = "if ! kill -0 \"$(cat ~/.tend/tend.sock.lock 2>/dev/null)\" 2>/dev/null; then cd ~ && setsid ~/.tend/bin/tend-daemon --socket-path ~/.tend/tend.sock --contexts-directory ~/.tend/contexts --repository-path \"$HOME\" --registry-path ~/.tend/session-registry.json < /dev/null >> ~/.tend/daemon.log 2>&1 & fi";

pub(crate) fn probe_ssh_arguments(host: &str) -> Vec<String> {
    crate::ssh::remote_arguments(host, &["true"])
}

pub(crate) fn detect_arch_arguments(host: &str) -> Vec<String> {
    crate::ssh::remote_arguments(host, &["uname", "-sm"])
}

pub(crate) fn create_root_arguments(host: &str) -> Vec<String> {
    crate::ssh::login_shell_arguments(host, CREATE_ROOT_SCRIPT)
}

pub(crate) fn push_binary_arguments(host: &str) -> Vec<String> {
    crate::ssh::login_shell_arguments(host, PUSH_BINARY_SCRIPT)
}

pub(crate) fn start_daemon_arguments(host: &str) -> Vec<String> {
    crate::ssh::login_shell_arguments(host, START_DAEMON_SCRIPT)
}

/// Map `uname -sm` output to the bundled Linux daemon target triple. Anything
/// else fails detect-arch with the raw output as the stage detail.
/// SEARCH the output for a line naming a supported host, rather than matching
/// the whole of it. See the rule in `ssh.rs`: this reads a value off a stream
/// another writer also uses, and the far side's rc files are that writer.
/// Exact-matching the blob answered "unsupported architecture" for a host whose
/// architecture was fine and whose `.bashrc` merely said hello.
pub(crate) fn target_triple_for_uname(uname: &str) -> Result<&'static str, ()> {
    uname
        .lines()
        .find_map(|line| match line.trim() {
            "Linux x86_64" => Some("x86_64-unknown-linux-gnu"),
            "Linux aarch64" | "Linux arm64" => Some("aarch64-unknown-linux-gnu"),
            _ => None,
        })
        .ok_or(())
}

/// The bundled daemon file name for a detected target triple.
pub(crate) fn daemon_binary_name(triple: &str) -> String {
    format!("tend-daemon-{triple}")
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProvisionStage {
    pub id: &'static str,
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

impl ProvisionStage {
    fn ok(id: &'static str) -> Self {
        Self {
            id,
            ok: true,
            detail: None,
        }
    }

    fn ok_with(id: &'static str, detail: &str) -> Self {
        Self {
            id,
            ok: true,
            detail: Some(detail.to_owned()),
        }
    }

    fn failed(id: &'static str, detail: Option<String>) -> Self {
        Self {
            id,
            ok: false,
            detail,
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProvisionResult {
    pub host: String,
    pub stages: Vec<ProvisionStage>,
}

/// Executes the provision pipeline's side effects. Injected so tests exercise
/// the pure stage sequence without ever spawning ssh or sleeping.
pub(crate) trait ProvisionRunner {
    /// Run `ssh <arguments>`, optionally streaming a local file to stdin.
    /// `Ok(stdout)` on exit 0, `Err(())` otherwise.
    fn run_ssh(&self, arguments: &[String], stdin_file: Option<&Path>) -> Result<String, ()>;
    /// Ensure the home's tunnel + daemon are reachable through the forwarded
    /// socket, returning `true` only once it reports Joined.
    fn ensure_home(&self) -> bool;
    /// Sleep between verify-health probes (injected so tests control time).
    fn sleep(&self, duration: Duration);
}

/// Run the provisioning pipeline for one home. Stages run in order and stop at
/// the first failure; stages that are never reached are omitted (not failed).
/// Nothing remote is ever deleted, so re-provisioning is the repair path.
pub(crate) fn provision_home(
    host: &str,
    resources_directory: &Path,
    runner: &dyn ProvisionRunner,
) -> ProvisionResult {
    let mut stages = Vec::new();
    let result = |stages| ProvisionResult {
        host: host.to_owned(),
        stages,
    };

    if runner.run_ssh(&probe_ssh_arguments(host), None).is_err() {
        stages.push(ProvisionStage::failed("probe-ssh", None));
        return result(stages);
    }
    stages.push(ProvisionStage::ok("probe-ssh"));

    let triple = match runner.run_ssh(&detect_arch_arguments(host), None) {
        Err(()) => {
            stages.push(ProvisionStage::failed("detect-arch", None));
            return result(stages);
        }
        Ok(uname) => match target_triple_for_uname(&uname) {
            Ok(triple) => {
                stages.push(ProvisionStage::ok_with("detect-arch", triple));
                triple
            }
            Err(()) => {
                stages.push(ProvisionStage::failed(
                    "detect-arch",
                    Some(uname.trim().to_owned()),
                ));
                return result(stages);
            }
        },
    };

    if runner.run_ssh(&create_root_arguments(host), None).is_err() {
        stages.push(ProvisionStage::failed("create-root", None));
        return result(stages);
    }
    stages.push(ProvisionStage::ok("create-root"));

    let binary = resources_directory.join(daemon_binary_name(triple));
    if runner
        .run_ssh(&push_binary_arguments(host), Some(&binary))
        .is_err()
    {
        stages.push(ProvisionStage::failed("push-binary", None));
        return result(stages);
    }
    stages.push(ProvisionStage::ok("push-binary"));

    if runner.run_ssh(&start_daemon_arguments(host), None).is_err() {
        stages.push(ProvisionStage::failed("start-daemon", None));
        return result(stages);
    }
    stages.push(ProvisionStage::ok("start-daemon"));

    let mut healthy = false;
    for probe in 0..VERIFY_HEALTH_MAX_PROBES {
        if probe > 0 {
            runner.sleep(VERIFY_HEALTH_PROBE_INTERVAL);
        }
        if runner.ensure_home() {
            healthy = true;
            break;
        }
    }
    stages.push(if healthy {
        ProvisionStage::ok("verify-health")
    } else {
        ProvisionStage::failed("verify-health", None)
    });
    result(stages)
}

#[cfg(test)]
mod tests {
    use std::{
        cell::RefCell,
        path::{Path, PathBuf},
        time::Duration,
    };

    use super::{
        ProvisionResult, ProvisionRunner, ProvisionStage, create_root_arguments,
        detect_arch_arguments, probe_ssh_arguments, provision_home, push_binary_arguments,
        start_daemon_arguments, target_triple_for_uname,
    };

    #[test]
    fn a_banner_before_the_uname_does_not_become_an_unsupported_cpu() {
        // sshd's non-login bash sources ~/.bashrc, and Debian's stock guard
        // only silences dotfiles that respect it — nvm's installer writes
        // above it. Observed for real against the container:
        //
        //   detect-arch    FAILED — unsupported: [bashrc] sourced above the guard
        //   Linux x86_64
        //
        // The architecture was fine. Reading the whole blob was what was broken.
        assert_eq!(
            target_triple_for_uname("[profile] nvm loaded\nLinux x86_64\n"),
            Ok("x86_64-unknown-linux-gnu"),
        );
        assert_eq!(
            target_triple_for_uname("Linux aarch64\ntrailing banner\n"),
            Ok("aarch64-unknown-linux-gnu"),
        );
        // And a host Tend genuinely cannot serve is still refused, however
        // chatty it is.
        assert!(target_triple_for_uname("[motd] hello\nDarwin arm64\n").is_err());
    }

    #[test]
    fn each_stage_has_the_exact_ssh_argv_the_devbox_recipe_expects() {
        assert_eq!(
            probe_ssh_arguments("devbox"),
            vec!["-o", "BatchMode=yes", "devbox", "--", "true"],
        );
        assert_eq!(
            detect_arch_arguments("devbox"),
            vec!["-o", "BatchMode=yes", "devbox", "--", "uname", "-sm"],
        );
        assert_eq!(
            create_root_arguments("devbox"),
            vec![
                "-o",
                "BatchMode=yes",
                "devbox",
                "--",
                "sh",
                "-lc",
                "'mkdir -p ~/.tend/bin ~/.tend/contexts'",
            ],
        );
        assert_eq!(
            push_binary_arguments("devbox"),
            vec![
                "-o",
                "BatchMode=yes",
                "devbox",
                "--",
                "sh",
                "-lc",
                "'cat > ~/.tend/bin/tend-daemon.new && chmod +x ~/.tend/bin/tend-daemon.new && mv ~/.tend/bin/tend-daemon.new ~/.tend/bin/tend-daemon'",
            ],
        );
    }

    #[test]
    fn start_daemon_checks_the_socket_lock_then_setsids_without_a_single_quote() {
        let arguments = start_daemon_arguments("devbox");
        let script = arguments.last().expect("a script argument");
        // The whole script is one single-quoted argument, and contains none of
        // its own single quotes so the wrapping can never be broken out of.
        assert!(script.starts_with('\'') && script.ends_with('\''));
        assert_eq!(script.matches('\'').count(), 2);
        let inner = &script[1..script.len() - 1];
        assert_eq!(
            inner,
            "if ! kill -0 \"$(cat ~/.tend/tend.sock.lock 2>/dev/null)\" 2>/dev/null; then cd ~ && setsid ~/.tend/bin/tend-daemon --socket-path ~/.tend/tend.sock --contexts-directory ~/.tend/contexts --repository-path \"$HOME\" --registry-path ~/.tend/session-registry.json < /dev/null >> ~/.tend/daemon.log 2>&1 & fi",
        );
    }

    #[test]
    fn arch_detection_maps_only_the_supported_linux_unames() {
        assert_eq!(
            target_triple_for_uname("Linux x86_64\n"),
            Ok("x86_64-unknown-linux-gnu"),
        );
        assert_eq!(
            target_triple_for_uname("Linux aarch64"),
            Ok("aarch64-unknown-linux-gnu"),
        );
        assert_eq!(
            target_triple_for_uname("Linux arm64\n"),
            Ok("aarch64-unknown-linux-gnu"),
        );
        for unsupported in ["Darwin arm64", "Linux i686", "Linux mips", ""] {
            assert_eq!(target_triple_for_uname(unsupported), Err(()));
        }
    }

    enum Step {
        Ssh {
            arguments: Vec<String>,
            stdin_file: Option<PathBuf>,
        },
        Ensure,
        Sleep(Duration),
    }

    struct ScriptedRunner {
        ssh_results: RefCell<Vec<Result<String, ()>>>,
        ensure_results: RefCell<Vec<bool>>,
        steps: RefCell<Vec<Step>>,
    }

    impl ScriptedRunner {
        fn new(ssh_results: Vec<Result<String, ()>>, ensure_results: Vec<bool>) -> Self {
            Self {
                ssh_results: RefCell::new(ssh_results),
                ensure_results: RefCell::new(ensure_results),
                steps: RefCell::new(Vec::new()),
            }
        }
    }

    impl ProvisionRunner for ScriptedRunner {
        fn run_ssh(&self, arguments: &[String], stdin_file: Option<&Path>) -> Result<String, ()> {
            self.steps.borrow_mut().push(Step::Ssh {
                arguments: arguments.to_vec(),
                stdin_file: stdin_file.map(Path::to_path_buf),
            });
            self.ssh_results
                .borrow_mut()
                .remove(0)
        }

        fn ensure_home(&self) -> bool {
            self.steps.borrow_mut().push(Step::Ensure);
            self.ensure_results.borrow_mut().remove(0)
        }

        fn sleep(&self, duration: Duration) {
            self.steps.borrow_mut().push(Step::Sleep(duration));
        }
    }

    #[test]
    fn a_full_run_streams_the_detected_binary_and_verifies_health() {
        let runner = ScriptedRunner::new(
            vec![
                Ok(String::new()),          // probe-ssh
                Ok("Linux x86_64\n".into()), // detect-arch
                Ok(String::new()),          // create-root
                Ok(String::new()),          // push-binary
                Ok(String::new()),          // start-daemon
            ],
            vec![false, true], // verify-health: second probe joins
        );

        let result = provision_home(
            "devbox",
            Path::new("/app/resources"),
            &runner,
        );

        assert_eq!(
            result,
            ProvisionResult {
                host: "devbox".into(),
                stages: vec![
                    ProvisionStage::ok("probe-ssh"),
                    ProvisionStage::ok_with("detect-arch", "x86_64-unknown-linux-gnu"),
                    ProvisionStage::ok("create-root"),
                    ProvisionStage::ok("push-binary"),
                    ProvisionStage::ok("start-daemon"),
                    ProvisionStage::ok("verify-health"),
                ],
            },
        );

        // push-binary streamed the arch-matched binary; verify-health slept once
        // between its two probes.
        let steps = runner.steps.borrow();
        let push = steps
            .iter()
            .find_map(|step| match step {
                Step::Ssh {
                    arguments,
                    stdin_file,
                } if arguments == &push_binary_arguments("devbox") => Some(stdin_file.clone()),
                _ => None,
            })
            .expect("a push-binary ssh step");
        assert_eq!(
            push,
            Some(PathBuf::from(
                "/app/resources/tend-daemon-x86_64-unknown-linux-gnu",
            )),
        );
        let sleeps: Vec<Duration> = steps
            .iter()
            .filter_map(|step| match step {
                Step::Sleep(duration) => Some(*duration),
                _ => None,
            })
            .collect();
        assert_eq!(sleeps, vec![super::VERIFY_HEALTH_PROBE_INTERVAL]);
    }

    #[test]
    fn provisioning_stops_at_the_first_failed_stage_and_omits_later_stages() {
        let runner = ScriptedRunner::new(
            vec![
                Ok(String::new()),         // probe-ssh
                Ok("Linux riscv64".into()), // detect-arch: unsupported
            ],
            Vec::new(),
        );

        let result = provision_home("devbox", Path::new("/app/resources"), &runner);

        assert_eq!(
            result.stages,
            vec![
                ProvisionStage::ok("probe-ssh"),
                ProvisionStage::failed("detect-arch", Some("Linux riscv64".into())),
            ],
        );
        // create-root onward never ran.
        assert!(!runner.steps.borrow().iter().any(|step| matches!(
            step,
            Step::Ssh { arguments, .. } if arguments == &create_root_arguments("devbox")
        )));
    }

    #[test]
    fn an_unreachable_host_reports_only_the_probe_stage() {
        let runner = ScriptedRunner::new(vec![Err(())], Vec::new());

        let result = provision_home("devbox", Path::new("/app/resources"), &runner);

        assert_eq!(
            result.stages,
            vec![ProvisionStage::failed("probe-ssh", None)],
        );
    }

    #[test]
    fn a_failure_at_any_stage_boundary_stops_with_that_stage_failed_and_omits_the_rest() {
        // The five ssh stages in order, each paired with the ssh results that
        // reach it and then fail it. Every later stage must be absent (omitted,
        // not failed) because the pipeline stops at the first failure — the
        // idempotent re-provision-as-repair contract depends on this.
        let cases: [(&str, Vec<Result<String, ()>>); 5] = [
            ("probe-ssh", vec![Err(())]),
            ("detect-arch", vec![Ok(String::new()), Err(())]),
            (
                "create-root",
                vec![Ok(String::new()), Ok("Linux x86_64".into()), Err(())],
            ),
            (
                "push-binary",
                vec![
                    Ok(String::new()),
                    Ok("Linux x86_64".into()),
                    Ok(String::new()),
                    Err(()),
                ],
            ),
            (
                "start-daemon",
                vec![
                    Ok(String::new()),
                    Ok("Linux x86_64".into()),
                    Ok(String::new()),
                    Ok(String::new()),
                    Err(()),
                ],
            ),
        ];

        for (failing_stage, ssh_results) in cases {
            let runner = ScriptedRunner::new(ssh_results, Vec::new());
            let result = provision_home("devbox", Path::new("/app/resources"), &runner);

            let last = result.stages.last().expect("at least one stage");
            assert_eq!(last.id, failing_stage, "wrong stage failed");
            assert!(!last.ok, "{failing_stage} should have failed");
            // Nothing ran after the failing stage: exactly the reached stages are
            // reported, and verify-health (the only stage past start-daemon) is
            // never present on any of these failures.
            assert!(
                !result.stages.iter().any(|stage| stage.id == "verify-health"),
                "{failing_stage} failure leaked a verify-health stage",
            );
        }
    }

    #[test]
    fn a_daemon_that_never_answers_fails_verify_health_after_the_probe_budget() {
        let runner = ScriptedRunner::new(
            vec![
                Ok(String::new()),
                Ok("Linux aarch64".into()),
                Ok(String::new()),
                Ok(String::new()),
                Ok(String::new()),
            ],
            vec![false; 10],
        );

        let result = provision_home("devbox", Path::new("/app/resources"), &runner);

        assert_eq!(
            result.stages.last(),
            Some(&ProvisionStage::failed("verify-health", None)),
        );
        assert_eq!(
            runner
                .steps
                .borrow()
                .iter()
                .filter(|step| matches!(step, Step::Ensure))
                .count(),
            10,
        );
    }

    #[test]
    fn a_provision_result_serializes_stage_ids_ok_and_optional_detail() {
        assert_eq!(
            serde_json::to_value(ProvisionResult {
                host: "devbox".into(),
                stages: vec![
                    ProvisionStage::ok("probe-ssh"),
                    ProvisionStage::failed("detect-arch", Some("Linux i686".into())),
                ],
            })
            .expect("serialize provision result"),
            serde_json::json!({
                "host": "devbox",
                "stages": [
                    { "id": "probe-ssh", "ok": true },
                    { "id": "detect-arch", "ok": false, "detail": "Linux i686" },
                ],
            }),
        );
    }
}
