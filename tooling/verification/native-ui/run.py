#!/usr/bin/env python3
"""Build and exercise a separate QA iOS app using installed Xcode tooling only."""
import argparse
from contextlib import ExitStack, contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import plistlib
import shutil
import signal
import subprocess
import uuid
import re
import stat
import time
from urllib.parse import urlsplit


class HarnessFailure(RuntimeError):
    def __init__(self, primary, cleanup_errors):
        self.primary = primary
        self.cleanup_errors = cleanup_errors
        messages = ([f"primary: {primary}"] if primary is not None else [])
        messages.extend(f"{label}: {error}" for label, error in cleanup_errors)
        super().__init__("; ".join(messages))


def execute(args, *, cwd, env, log, timeout=1800, check=True, capture=False,
            spawn=subprocess.Popen, signal_group=os.killpg, observe=None):
    print("Running:", " ".join(map(str, args)), flush=True)
    with open(log, "w") as output:
        process = spawn(list(map(str, args)), cwd=cwd, env=env,
                        stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            deadline = time.monotonic() + timeout
            while True:
                if observe is not None:
                    observe()
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise subprocess.TimeoutExpired(args, timeout)
                try:
                    status = process.wait(timeout=min(0.1, remaining) if observe else timeout)
                    if observe is not None:
                        observe()
                        if time.monotonic() > deadline:
                            raise subprocess.TimeoutExpired(args, timeout)
                    break
                except subprocess.TimeoutExpired:
                    if observe is None:
                        raise
        except BaseException as primary:
            errors = []
            for sig in (signal.SIGTERM, signal.SIGKILL):
                try:
                    signal_group(process.pid, sig)
                except ProcessLookupError:
                    pass
                except BaseException as error:
                    errors.append((f"signal {sig}", error))
                try:
                    process.wait(timeout=10)
                    break
                except BaseException as error:
                    errors.append((f"join after {sig}", error))
            raise HarnessFailure(primary, errors) from primary
        if check and status:
            raise subprocess.CalledProcessError(status, args)
    return subprocess.CompletedProcess(args, status, Path(log).read_text() if capture else None)


class AppearanceStimulus:
    """Consume four nonce-bound Swift readiness lines while the command owns its log."""
    phases = ("light", "dark", "light", "dark")

    def __init__(self, log, nonce, device, call):
        self.log, self.nonce, self.device, self.call = log, nonce, device, call
        self.offset, self.pending = 0, b""
        self.original, self.applied = None, []
        self.error = None

    def __call__(self):
        if self.error is not None:
            raise self.error
        try:
            with self.log.open("rb") as source:
                source.seek(self.offset)
                chunk = source.read(1024 * 1024 + 1)
                if len(chunk) > 1024 * 1024:
                    raise RuntimeError("appearance log backlog exceeds bound")
                self.offset = source.tell()
            self.pending += chunk
            lines = self.pending.split(b"\n")
            self.pending = lines.pop()
            if len(self.pending) > 65536:
                raise RuntimeError("appearance log line exceeds bound")
            for line in lines:
                if b"TEND_QA_APPEARANCE:" not in line:
                    continue
                expected = f"TEND_QA_APPEARANCE:{self.nonce}:{len(self.applied)}:"
                phase = self.phases[len(self.applied)] if len(self.applied) < len(self.phases) else None
                if phase is None or line.decode("utf-8").strip() != expected + phase:
                    raise RuntimeError("appearance marker duplicate, malformed, or out of order")
                if self.original is None:
                    self.original = self.read("original")
                self.call(["xcrun", "simctl", "ui", self.device, "appearance", phase],
                          f"appearance-{len(self.applied)}-set", timeout=2)
                if self.read(str(len(self.applied))) != phase:
                    raise RuntimeError("appearance host readback mismatch")
                self.applied.append(phase)
        except FileNotFoundError:
            if self.offset:
                raise
        except BaseException as error:
            self.error = error
            raise

    def read(self, label):
        value = self.call(["xcrun", "simctl", "ui", self.device, "appearance"],
                          "appearance-" + label + "-readback", timeout=2, capture=True).stdout.strip()
        if value not in ("light", "dark"):
            raise RuntimeError("appearance host readback invalid")
        return value

    def finish(self):
        if self.error is not None:
            raise self.error
        if tuple(self.applied) != self.phases or b"TEND_QA_APPEARANCE:" in self.pending:
            raise RuntimeError("appearance markers missing or incomplete")


def ensure_owned_booted(device, call):
    listing = json.loads(call(["xcrun", "simctl", "list", "devices", device, "-j"],
                              "appearance-device-state", timeout=5, capture=True).stdout)
    states = [entry["state"] for entries in listing["devices"].values()
              for entry in entries if entry["udid"].upper() == device.upper()]
    if states not in (["Shutdown"], ["Booted"]):
        raise RuntimeError("Owned simulator state unavailable for collection")
    call(["xcrun", "simctl", "bootstatus", device, "-b"], "appearance-device-boot", timeout=10)


def persist_json(path, value):
    temporary = path.with_name(path.name + ".next")
    temporary.write_text(json.dumps(value, indent=2) + "\n")
    temporary.replace(path)


@contextmanager
def stage_lock(run):
    with (run / ".stage.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise RuntimeError("Another stage owns this run; wait for it to finish") from error
        yield


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def tree_hashes(root, excluded=()):
    result = {}
    if not root.is_dir():
        raise RuntimeError(f"Missing artifact directory: {root}")
    for parent, directories, files in os.walk(root):
        parent = Path(parent)
        directories[:] = sorted(name for name in directories
                                if str((parent / name).relative_to(root)) not in excluded)
        for name in directories:
            if (parent / name).is_symlink():
                raise RuntimeError(f"Unbound directory symlink: {parent / name}")
        for name in sorted(files):
            path = parent / name
            result[str(path.relative_to(root))] = digest(path)
    return result


def source_hashes(candidate):
    return tree_hashes(candidate, excluded=(".git", "node_modules", ".cache", "native/tend-shell/gen",
        "native/tend-shell/binaries", "apps/desktop/dist", "apps/mobile/dist", "apps/mobile/web/dist"))


def prepare_bootstrap(run, origin):
    url = urlsplit(origin)
    if (url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port or
            url.username or url.password or url.path or url.query or url.fragment):
        raise ValueError("QA relay origin must be an explicit http://127.0.0.1:<port> loopback origin")
    source = run / "candidate/apps/mobile/bootstrap"
    entry = source / "index.html"
    literal = 'const RELAY_ORIGIN = "https://tend-relay.tend-relay.workers.dev";'
    text = entry.read_text()
    if text.count(literal) != 1:
        raise RuntimeError("Expected exactly one deployment relay-origin literal")
    target = run / "qa-bootstrap"
    shutil.copytree(source, target)
    (target / "index.html").write_text(text.replace(literal, 'const RELAY_ORIGIN = ' + json.dumps(origin) + ';'))
    return {"origin": origin, "original": tree_hashes(source), "prepared": tree_hashes(target)}


def signing_hashes(run):
    return {name: digest(run / name) for name in ("qa.entitlements", "qa-project.json")}


def app_inputs(run):
    inputs = {"source": source_hashes(run / "candidate"), "qaConfig": digest(run / "qa.tauri.json"),
              "qaSigning": signing_hashes(run)}
    if (run / "qa-bootstrap").exists():
        inputs["qaBootstrap"] = tree_hashes(run / "qa-bootstrap")
    if (run / "qa-probe").exists():
        inputs["qaProbe"] = tree_hashes(run / "qa-probe")
    return inputs


def qa_entitlements(bundle):
    if not re.fullmatch(r"dev\.tend\.qa\.[A-Za-z0-9-]+", bundle):
        raise ValueError("Expected a unique QA bundle identifier")
    return {"application-identifier": bundle, "keychain-access-groups": [bundle]}


def qa_signing(bundle):
    return {"identifier": bundle, "signature": "adhoc", "entitlements": qa_entitlements(bundle)}


def prepare_signing(run, bundle, *, appearance_probe=None):
    (run / "qa.entitlements").write_bytes(plistlib.dumps(qa_entitlements(bundle)))
    settings = {"CODE_SIGN_IDENTITY": "-", "CODE_SIGN_STYLE": "Manual", "CODE_SIGNING_ALLOWED": "YES",
                "CODE_SIGNING_REQUIRED": "YES", "DEVELOPMENT_TEAM": "", "PROVISIONING_PROFILE": "",
                "PROVISIONING_PROFILE_SPECIFIER": "", "CODE_SIGN_ENTITLEMENTS": str(run / "qa.entitlements")}
    persist_json(run / "qa-project.json", {"include": ["project.yml"], "targets": {
        "tend-native_iOS": {"settings": {"base": {
            f"{key}[sdk=iphonesimulator*]": value for key, value in settings.items()}}}}})
    if appearance_probe is not None:
        target = run / "qa-probe"
        target.mkdir()
        shutil.copyfile(appearance_probe, target / "AppearanceProbe.mm")
        project = json.loads((run / "qa-project.json").read_text())
        project["targets"]["tend-native_iOS"]["sources"] = [
            {"path": str(target / "AppearanceProbe.mm"), "compilerFlags": "-fobjc-arc"}]
        persist_json(run / "qa-project.json", project)
    return signing_hashes(run)


def collect_appearance_probe(run, attempt, device, bundle, call):
    qa_entitlements(bundle)
    device = str(uuid.UUID(device)).upper()
    container = Path(call(["xcrun", "simctl", "get_app_container", device, bundle, "data"],
                          "appearance-container", timeout=10, capture=True).stdout.strip())
    if not container.is_absolute() or not container.is_dir():
        raise RuntimeError("Missing owned QA app data container")
    # Hold actual directories so a Documents symlink cannot redirect collection.
    with ExitStack() as custody:
        directory_flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
        container_fd = os.open(container, directory_flags)
        custody.callback(os.close, container_fd)
        documents_fd = os.open("Documents", directory_flags, dir_fd=container_fd)
        custody.callback(os.close, documents_fd)
        source_fd = os.open("tend-appearance-probe.jsonl", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK,
                            dir_fd=documents_fd)
        custody.callback(os.close, source_fd)
        with os.fdopen(source_fd, "rb", closefd=False) as stream:
            metadata = os.fstat(stream.fileno())
            if not stat.S_ISREG(metadata.st_mode) or metadata.st_size > 262144:
                raise RuntimeError("Invalid appearance probe file bound")
            data = stream.read(262145)
    if not data or len(data) > 262144:
        raise RuntimeError("Missing or oversized appearance probe records")
    rows = data.splitlines()
    if len(rows) > 120:
        raise RuntimeError("Too many appearance probe records")
    native = {"screenStyle", "windowStyle", "windowOverride", "webViewStyle", "webViewOverride"}
    for line in rows:
        if len(line) > 4096:
            raise RuntimeError("Oversized appearance probe row")
        row = json.loads(line)
        if not isinstance(row, dict) or set(row) not in (native | {"timestampMs", "status"}, native | {"timestampMs", "status", "page"}):
            raise RuntimeError("Unexpected appearance probe fields")
        if (type(row["timestampMs"]) is not int or row["timestampMs"] < 0 or
                any(type(row[key]) is not int or row[key] not in (0, 1, 2) for key in native) or
                row["status"] not in ("ok", "no-webview", "javascript-error")):
            raise RuntimeError("Invalid appearance probe values")
        page = row.get("page")
        if row["status"] == "ok":
            if (not isinstance(page, dict) or set(page) != {"matchesDark", "eventCount", "appearance", "surface"} or
                    type(page["matchesDark"]) is not bool or type(page["eventCount"]) is not int or
                    not 0 <= page["eventCount"] <= 1000000 or page["appearance"] not in (None, "light", "dark", "system") or
                    (page["surface"] is not None and (not isinstance(page["surface"], str) or
                     not re.fullmatch(r"#[0-9a-fA-F]{3,8}|rgba?\([0-9.,% ]{1,64}\)", page["surface"])))):
                raise RuntimeError("Invalid appearance probe page values")
        elif "page" in row:
            raise RuntimeError("Unexpected appearance probe page")
    target = attempt / "appearance-probe.jsonl"
    with target.open("xb") as output:
        os.chmod(target, 0o600)
        output.write(data)
    return {"path": str(target), "sha256": digest(target), "rows": len(rows), "bytes": len(data),
            "simulator": device, "bundleIdentifier": bundle}


def app_build_env(env):
    env = dict(env)
    for key in ("XCODE_XCCONFIG_FILE", "APPLE_DEVELOPMENT_TEAM", "IOS_CERTIFICATE", "IOS_CERTIFICATE_PASSWORD", "IOS_MOBILE_PROVISION",
                "APPLE_API_KEY", "APPLE_API_ISSUER", "APPLE_API_KEY_PATH"):
        env.pop(key, None)
    return env


def app_signing(run, manifest, env, logs, *, command=execute):
    app = Path(manifest["app"])
    command(["codesign", "--verify", "--strict", app], cwd=run, env=env,
            log=logs / "signature-verify.log", timeout=30)
    output = command(["codesign", "--display", "--verbose=2", "--entitlements", "-", "--xml", app],
                     cwd=run, env=env, log=logs / "signature-identity.log", timeout=30, capture=True).stdout
    xml = re.search(r"(<\?xml.*?</plist>)", output, re.DOTALL)
    if xml is None:
        raise RuntimeError("QA signing identity is missing entitlements")
    if plistlib.loads(xml.group(1).encode()) != {}:
        raise RuntimeError("Unexpected simulator signature entitlements")
    lines = output.splitlines()
    if ("Identifier=" + manifest["bundleIdentifier"] not in lines or "Signature=adhoc" not in lines
            or "TeamIdentifier=not set" not in lines or "Info.plist=not bound" in lines):
        raise RuntimeError("Expected ad-hoc QA signing identity without a development team")
    # Xcode embeds simulator entitlements in the signed Mach-O, not its signature plist.
    info = plistlib.loads((app / "Info.plist").read_bytes())
    output = command(["xcrun", "otool", "-arch", "arm64", "-X", "-s", "__TEXT", "__entitlements",
                      app / info["CFBundleExecutable"]], cwd=run, env=env,
                     log=logs / "simulator-entitlements.log", timeout=30, capture=True).stdout
    words = []
    for line in output.splitlines():
        fields = line.split()
        if not fields or not re.fullmatch(r"[0-9a-fA-F]{16}", fields[0]):
            raise RuntimeError("Malformed simulator signing entitlements")
        for word in fields[1:]:
            if not re.fullmatch(r"(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{2})", word):
                raise RuntimeError("Malformed simulator signing entitlements")
            words.append(bytes.fromhex(word)[::-1])
    if not words:
        raise RuntimeError("Missing simulator signing entitlements")
    signing = qa_signing(manifest["bundleIdentifier"])
    if plistlib.loads(b"".join(words).rstrip(b"\x00")) != signing["entitlements"]:
        raise RuntimeError("QA signing identity or keychain group mismatch")
    return signing


def runner_inputs(run):
    return {path.name: digest(path) for path in sorted((run / "runner").glob("*.swift"))} | {"project.json": digest(run / "runner/project.json")}


def record_build(run, manifest, name, inputs, artifacts, **binding):
    current = app_inputs(run) if name == "app" else runner_inputs(run)
    if current != inputs:
        raise RuntimeError(f"{name} input drift during build")
    relative = str(artifacts.resolve().relative_to(run.resolve()))
    manifest.setdefault("builds", {})[name] = {"inputs": inputs, "artifactRoot": relative,
                                             "artifacts": tree_hashes(artifacts), **binding}


def verify_test_inputs(run, manifest):
    for name, current in (("app", app_inputs(run)), ("runner", runner_inputs(run))):
        record = manifest.get("builds", {}).get(name)
        if not record:
            raise RuntimeError(f"Missing {name} build binding; rerun its build stage")
        if current != record["inputs"]:
            raise RuntimeError(f"{name} input drift since build")
        artifacts = (run / record["artifactRoot"]).resolve()
        artifacts.relative_to(run.resolve())
        if tree_hashes(artifacts) != record["artifacts"]:
            raise RuntimeError(f"{name} artifact drift since build")
    app = Path(manifest["app"]).resolve()
    if app != (run / manifest["builds"]["app"]["artifactRoot"]).resolve():
        raise RuntimeError("app path drift since build")
    info = plistlib.loads((app / "Info.plist").read_bytes())
    if not manifest["bundleIdentifier"].startswith("dev.tend.qa.") or info["CFBundleIdentifier"] != manifest["bundleIdentifier"]:
        raise RuntimeError("QA app identity drift")
    if info.get("CFBundleSupportedPlatforms") != ["iPhoneSimulator"]:
        raise RuntimeError("Expected an iOS simulator app")
    signing = manifest["builds"]["app"].get("signing")
    if not signing:
        raise RuntimeError("Missing QA signing binding; rerun the app build stage")
    if signing != qa_signing(manifest["bundleIdentifier"]):
        raise RuntimeError("QA signing binding drift")


def execution_spec(run, manifest, attempt, *, pair_code=None, form_factor=None, appearance_nonce=None):
    paths = list((run / "derived/Build/Products").glob("*.xctestrun"))
    if len(paths) != 1:
        raise RuntimeError("Expected exactly one generated xctestrun")
    source = paths[0]
    test_run = plistlib.loads(source.read_bytes())
    version = test_run["__xctestrun_metadata__"]["FormatVersion"]
    if version == 1:
        targets = [value for key, value in test_run.items() if key != "__xctestrun_metadata__"]
    elif version == 2:
        targets = [target for config in test_run["TestConfigurations"] for target in config["TestTargets"]]
    else:
        raise RuntimeError(f"Unsupported xctestrun version: {version}")
    for target in targets:
        target["UITargetAppPath"] = manifest["app"]
        target["UITargetAppBundleIdentifier"] = manifest["bundleIdentifier"]
        target["UseUITargetAppProvidedByTests"] = False
        dependencies = target.setdefault("DependentProductPaths", [])
        if manifest["app"] not in dependencies:
            dependencies.append(manifest["app"])
        environment = target.setdefault("EnvironmentVariables", {})
        environment["TEND_QA_BUNDLE_ID"] = manifest["bundleIdentifier"]
        if pair_code is not None:
            environment["TEND_QA_PAIR_CODE"] = pair_code
            environment["TEND_QA_FORM_FACTOR"] = form_factor
            environment["TEND_QA_APPEARANCE_NONCE"] = appearance_nonce
    def expand_root(value):
        if isinstance(value, str):
            return value.replace("__TESTROOT__", str(source.parent))
        if isinstance(value, dict):
            return {key: expand_root(item) for key, item in value.items()}
        if isinstance(value, list):
            return [expand_root(item) for item in value]
        return value
    path = attempt / "launcher.xctestrun"
    with path.open("xb") as output:
        os.chmod(path, 0o600)
        output.write(plistlib.dumps(expand_root(test_run)))
    return path


def run_native_test(run, manifest, env, *, command=execute, persist=persist_json,
                    pair_code=None, device_type=None, form_factor=None):
    if manifest.get("mode", "launcher") == "paired":
        if not pair_code or not re.fullmatch(r"[A-Z0-9 -]{6,32}", pair_code) or form_factor not in ("phone", "tablet"):
            raise ValueError("Paired test requires a fresh pairing code and phone/tablet form factor")
    elif pair_code is not None:
        raise ValueError("Pairing needs a prepared paired runner")
    verify_test_inputs(run, manifest)
    attempt = run / ("attempt-" + uuid.uuid4().hex[:8])
    attempt.mkdir()
    # The binding is already pinned to qa_signing(bundle); prove the artifact still carries it.
    app_signing(run, manifest, env, attempt, command=command)
    spec = None
    def call(args, name, **options):
        return command(args, cwd=run, env=env, log=attempt / (name + ".log"), **options)
    version = call(["xcodebuild", "-version"], "xcode-version", timeout=30, capture=True).stdout.strip()
    evidence = {"status": "running", "testStatus": "not-run", "xcode": version,
                "simulatorName": manifest["bundleIdentifier"] + "." + attempt.name,
                "xcresult": str(attempt / "launcher.xcresult"), "builds": manifest["builds"],
                "deviceType": device_type or manifest["deviceType"], "formFactor": form_factor}
    manifest.setdefault("attempts", []).append(evidence)
    device = None
    stimulus = None
    primary = None
    cleanup_errors = []
    try:
        # Ownership starts with creation, before metadata or manifest operations can fail.
        output = call(["xcrun", "simctl", "create", evidence["simulatorName"], evidence["deviceType"],
                       manifest["runtime"]], "create", timeout=30, capture=True).stdout.strip()
        device = str(uuid.UUID(output)).upper()
        evidence["simulator"] = device
        persist(run / "provenance.json", manifest)
        verify_test_inputs(run, manifest)
        app_signing(run, manifest, env, attempt, command=command)
        spec = attempt / "launcher.xctestrun"
        nonce = uuid.uuid4().hex
        execution_spec(run, manifest, attempt, pair_code=pair_code, form_factor=form_factor,
                       appearance_nonce=nonce)
        if manifest.get("mode") == "paired":
            stimulus = AppearanceStimulus(attempt / "test.log", nonce, device, call)
        call(["xcodebuild", "test-without-building", "-xctestrun", spec,
              "-destination", "platform=iOS Simulator,id=" + device, "-parallel-testing-enabled", "NO",
              "-resultBundlePath", attempt / "launcher.xcresult", "-test-timeouts-enabled", "YES",
              "-default-test-execution-time-allowance", "90", "-maximum-test-execution-time-allowance", "90"],
             "test", timeout=300, **({"observe": stimulus} if stimulus is not None else {}))
        evidence["testStatus"] = "passed"
    except BaseException as error:
        primary = error
        evidence["testStatus"] = "failed"
        evidence["primaryError"] = str(error)
    finally:
        # The observer runs synchronously inside the joined test command; no worker survives it.
        if stimulus is not None:
            try:
                stimulus.finish()
            except BaseException as error:
                cleanup_errors.append(("appearance stimulus", error))
            evidence["appearanceStimulus"] = {"applied": stimulus.applied, "original": stimulus.original}
        if spec is not None and pair_code is not None:
            try:
                spec.unlink(missing_ok=True)
            except BaseException as error:
                cleanup_errors.append(("pairing specification removal", error))
        if device is None:
            try:
                listing = json.loads(call(["xcrun", "simctl", "list", "devices", evidence["simulatorName"], "-j"],
                                          "creation-reconcile", timeout=30, capture=True).stdout)
                matches = [entry for entries in listing["devices"].values() for entry in entries
                           if entry["name"] == evidence["simulatorName"]]
                if len(matches) == 1:
                    device = matches[0]["udid"]
                    evidence["simulator"] = device
                elif matches:
                    raise RuntimeError("Ambiguous simulator creation; retained exact name for inspection")
            except BaseException as error:
                cleanup_errors.append(("creation reconciliation", error))
        if device is not None:
            probe = manifest["builds"]["app"]["inputs"].get("qaProbe")
            if probe or (stimulus is not None and stimulus.original is not None):
                try:
                    ensure_owned_booted(device, call)
                except BaseException as error:
                    cleanup_errors.append(("appearance device readiness", error))
            if stimulus is not None and stimulus.original is not None:
                try:
                    call(["xcrun", "simctl", "ui", device, "appearance", stimulus.original],
                         "appearance-restore", timeout=2)
                    if stimulus.read("restored") != stimulus.original:
                        raise RuntimeError("appearance restoration readback mismatch")
                    evidence["appearanceStimulus"]["restored"] = stimulus.original
                except BaseException as error:
                    cleanup_errors.append(("appearance restoration", error))
            if probe:
                try:
                    evidence["appearanceProbe"] = collect_appearance_probe(
                        run, attempt, device, manifest["bundleIdentifier"], call)
                except BaseException as error:
                    cleanup_errors.append(("appearance probe collection", error))
            try:
                result = call(["xcrun", "simctl", "shutdown", device], "shutdown", timeout=30, check=False)
                evidence["shutdownExitCode"] = result.returncode
            except BaseException as error:
                cleanup_errors.append(("shutdown", error))
            try:
                listing = json.loads(call(["xcrun", "simctl", "list", "devices", device, "-j"],
                                          "shutdown-state", timeout=30, capture=True).stdout)
                states = [entry["state"] for entries in listing["devices"].values()
                          for entry in entries if entry["udid"].upper() == device.upper()]
                evidence["shutdownState"] = states[0] if len(states) == 1 else "unknown"
                if evidence["shutdownState"] != "Shutdown":
                    raise RuntimeError("Owned simulator did not shut down")
            except BaseException as error:
                cleanup_errors.append(("list", error))
        evidence["status"] = "failed" if primary is not None or cleanup_errors else "passed"
        evidence["cleanupErrors"] = [f"{label}: {error}" for label, error in cleanup_errors]
        try:
            persist(run / "provenance.json", manifest)
        except BaseException as error:
            cleanup_errors.append(("manifest", error))
            evidence["status"] = "failed"
            evidence["cleanupErrors"] = [f"{label}: {error}" for label, error in cleanup_errors]
            try:
                persist(attempt / "outcome.json", evidence)
            except BaseException as error:
                cleanup_errors.append(("outcome", error))
    if primary is not None or cleanup_errors:
        raise HarnessFailure(primary, cleanup_errors) from primary
    return evidence


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=["prepare", "app", "runner", "test"])
    parser.add_argument("--run", type=Path, required=True, help="New absolute artifact directory")
    parser.add_argument("--source", type=Path, help="Explicit reviewed source checkout; prepare only")
    parser.add_argument("--appearance-probe", action="store_true", help="Compile QA-only appearance diagnostic; prepare only")
    parser.add_argument("--relay-origin", help="Owned loopback relay origin; prepare a paired QA flavor")
    parser.add_argument("--form-factor", choices=["phone", "tablet"], help="Paired test layout; test only")
    parser.add_argument("--runtime", default="com.apple.CoreSimulator.SimRuntime.iOS-26-5", help="Runtime identifier; prepare only")
    parser.add_argument("--device-type", default="com.apple.CoreSimulator.SimDeviceType.iPad-Pro-11-inch-M5-16GB",
                        help="Device-type identifier; prepare or paired test")
    args = parser.parse_args()
    run = args.run.resolve()
    if not args.run.is_absolute() or not str(run).startswith(("/private/tmp/", "/tmp/")):
        parser.error("Use a fresh run directory below /private/tmp")
    manifest_path = run / "provenance.json"
    if args.stage == "prepare":
        if not args.source or run.exists():
            parser.error("prepare requires --source and a nonexistent --run directory")
        source = args.source.resolve(strict=True)
        if not (source / "docs/rebuild-plan.md").is_file():
            parser.error("source must be a Tend checkout")
        run.mkdir(parents=True, mode=0o700)
        candidate = run / "candidate"
        execute(["rsync", "-a", "--exclude=.git", "--exclude=node_modules", "--exclude=.cache",
                 "--exclude=gen", "--exclude=dist", "--exclude=binaries", str(source) + "/", candidate],
                cwd=source, env=os.environ.copy(), log=run / "snapshot.log")
        (candidate / "node_modules").symlink_to((source / "node_modules").resolve(strict=True))
        files = source_hashes(candidate)
        bundle = "dev.tend.qa.r" + uuid.uuid4().hex[:16]
        signing_inputs = prepare_signing(run, bundle, appearance_probe=Path(__file__).with_name("AppearanceProbe.mm") if args.appearance_probe else None)
        manifest = {"source": str(source), "bundleIdentifier": bundle, "sourceSha256": files,
                    "qaSigningSha256": signing_inputs,
                    "runtime": args.runtime, "deviceType": args.device_type,
                    "mode": "paired" if args.relay_origin else "launcher",
                    "scope": "native paired empty Home" if args.relay_origin else "native launcher smoke"}
        if args.appearance_probe:
            manifest["qaProbeSha256"] = tree_hashes(run / "qa-probe")
        config = {"identifier": bundle, "productName": "Tend QA"}
        if args.relay_origin:
            manifest["bootstrapFlavor"] = prepare_bootstrap(run, args.relay_origin)
            config["build"] = {"frontendDist": str(run / "qa-bootstrap")}
        persist_json(run / "qa.tauri.json", config)
        manifest["qaConfigSha256"] = digest(run / "qa.tauri.json")
        persist_json(manifest_path, manifest)
        runner = run / "runner"
        runner.mkdir()
        test_source = "PairingSmoke.swift" if args.relay_origin else "LauncherSmoke.swift"
        shutil.copyfile(Path(__file__).with_name(test_source), runner / test_source)
        # A standalone UI runner uses the real, separately built app through UITargetAppPath.
        spec = {"name": "TendNativeSmoke", "options": {"deploymentTarget": {"iOS": "16.0"}},
                "settings": {"base": {"CODE_SIGNING_ALLOWED": "NO", "GENERATE_INFOPLIST_FILE": "YES",
                                      "SWIFT_VERSION": "5.0"}},
                "targets": {"LauncherSmoke": {"type": "bundle.ui-testing", "platform": "iOS",
                    "sources": [test_source],
                    "settings": {"base": {"PRODUCT_BUNDLE_IDENTIFIER": bundle + ".tests"}}}},
                "schemes": {"LauncherSmoke": {"build": {"targets": {"LauncherSmoke": "all"}},
                    "test": {"targets": ["LauncherSmoke"]}}}}
        persist_json(runner / "project.json", spec)
        print(manifest_path)
        return

    with stage_lock(run):
        run_stage(args.stage, run, device_type=args.device_type if args.form_factor else None, form_factor=args.form_factor)


def run_stage(stage, run, *, device_type=None, form_factor=None, command=execute):
    manifest_path = run / "provenance.json"
    manifest = json.loads(manifest_path.read_text())
    candidate = run / "candidate"
    native = candidate / "native/tend-shell"
    env = dict(os.environ, DEVELOPER_DIR="/Applications/Xcode.app/Contents/Developer",
               CARGO_TARGET_DIR=str(run / "cargo"), CARGO_NET_OFFLINE="true")
    env.pop("APPLE_DEVELOPMENT_TEAM", None)
    if stage == "app":
        env = app_build_env(env)
        inputs = app_inputs(run)
        if inputs["source"] != manifest["sourceSha256"]:
            raise RuntimeError("Prepared source drift before app build")
        if inputs["qaConfig"] != manifest.get("qaConfigSha256"):
            raise RuntimeError("Prepared QA config drift before app build; prepare a fresh run")
        if inputs["qaSigning"] != manifest.get("qaSigningSha256"):
            raise RuntimeError("Prepared QA signing input drift before app build; prepare a fresh run")
        if manifest.get("bootstrapFlavor") and inputs.get("qaBootstrap") != manifest["bootstrapFlavor"]["prepared"]:
            raise RuntimeError("Prepared QA bootstrap drift before app build; prepare a fresh run")
        if inputs.get("qaProbe") != manifest.get("qaProbeSha256"):
            raise RuntimeError("Prepared QA probe input drift before app build; prepare a fresh run")
        tauri = candidate / "node_modules/.bin/tauri"
        manifest.setdefault("builds", {}).pop("app", None)
        persist_json(manifest_path, manifest)
        command([tauri, "ios", "init", "--ci", "--skip-targets-install", "--config", run / "qa.tauri.json"],
                cwd=native, env=env, log=run / "app-init.log")
        command(["bash", "-c", 'source "$1"; gen_patch_apple "$2" "$3"', "native-ui",
                 candidate / "apps/mobile/gen-patch.sh", native / "gen/apple", native],
                cwd=native, env=env, log=run / "app-patch.log")
        apple = native / "gen/apple"
        shutil.copyfile(run / "qa-project.json", apple / "qa-project.json")
        command(["xcodegen", "generate", "--spec", "qa-project.json"], cwd=apple, env=env,
                log=run / "app-signing-project.log")
        command([tauri, "ios", "build", "--debug", "--target", "aarch64-sim", "--ci",
                 "--config", run / "qa.tauri.json"], cwd=native, env=env, log=run / "app-build.log")
        apps = list((native / "gen/apple/build/arm64-sim").glob("*.app"))
        if len(apps) != 1:
            raise RuntimeError(f"Expected one fresh app, found {apps}")
        app = apps[0]
        info = plistlib.loads((app / "Info.plist").read_bytes())
        if info["CFBundleIdentifier"] != manifest["bundleIdentifier"]:
            raise RuntimeError("Built app identity does not match this QA run")
        if info.get("CFBundleSupportedPlatforms") != ["iPhoneSimulator"]:
            raise RuntimeError("Expected a simulator application")
        manifest["app"] = str(app)
        signing = app_signing(run, manifest, env, run, command=command)
        record_build(run, manifest, "app", inputs, app, signing=signing)
        manifest["appSha256"] = manifest["builds"]["app"]["artifacts"]
        manifest["executableSha256"] = manifest["appSha256"][info["CFBundleExecutable"]]
        persist_json(manifest_path, manifest)
    elif stage == "runner":
        inputs = runner_inputs(run)
        manifest.setdefault("builds", {}).pop("runner", None)
        persist_json(manifest_path, manifest)
        execute(["xcodegen", "generate", "--spec", "project.json"], cwd=run / "runner", env=env,
                log=run / "runner-generate.log")
        execute(["xcodebuild", "build-for-testing", "-project", "TendNativeSmoke.xcodeproj",
                 "-scheme", "LauncherSmoke", "-destination", "generic/platform=iOS Simulator",
                 "-derivedDataPath", run / "derived", "-disableAutomaticPackageResolution"],
                cwd=run / "runner", env=env, log=run / "runner-build.log")
        record_build(run, manifest, "runner", inputs, run / "derived/Build/Products")
        persist_json(manifest_path, manifest)
    elif stage == "test":
        run_native_test(run, manifest, env, pair_code=os.environ.get("TEND_QA_PAIR_CODE"),
                        device_type=device_type, form_factor=form_factor)


if __name__ == "__main__":
    def interrupted(signum, frame):
        # Let the existing command/device owners unwind on fixture cancellation.
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        raise InterruptedError("Native harness cancelled")
    signal.signal(signal.SIGTERM, interrupted)
    main()
