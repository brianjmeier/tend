"""Behavior checks at the command boundary; no Xcode or simulator is started."""
import json
from pathlib import Path
import plistlib
import subprocess
import tempfile
import sys
import os
import unittest
import run as harness

DEVICE = '12345678-1234-1234-1234-123456789abc'
BUNDLE = 'dev.tend.qa.fixture'
ENTITLEMENTS = {'application-identifier': BUNDLE, 'keychain-access-groups': [BUNDLE]}
SIGNING = {'identifier': BUNDLE, 'signature': 'adhoc', 'entitlements': ENTITLEMENTS}


def otool_output(entitlements):
    data = plistlib.dumps(entitlements)
    rows = []
    for offset in range(0, len(data), 16):
        words = []
        for index in range(offset, min(offset + 16, len(data)), 4):
            part = data[index:index + 4]
            words.extend([part[::-1].hex()] if len(part) == 4 else [f'{byte:02x}' for byte in part])
        rows.append(f'{offset:016x}\t' + ' '.join(words))
    return '\n'.join(rows)


class Commands:
    def __init__(self, failures=None, shutdown_code=0, entitlements=ENTITLEMENTS):
        self.calls = []
        self.failures = failures or {}
        self.shutdown_code = shutdown_code
        self.name = None
        self.entitlements = entitlements

    def __call__(self, args, *, cwd, env, log, timeout, check=True, capture=False, observe=None):
        args = list(map(str, args))
        operation = args[2] if args[:2] == ['xcrun', 'simctl'] else args[1]
        self.calls.append(operation)
        if operation in ('create', 'shutdown', 'list', '-version'):
            assert 0 < timeout <= 30
        if operation == 'create':
            self.name = args[3]
        if operation in self.failures:
            raise self.failures[operation]
        output = ''
        if operation == 'create':
            output = DEVICE
        elif operation == '--display':
            output = f'Identifier={BUNDLE}\nSignature=adhoc\nTeamIdentifier=not set\n' + plistlib.dumps({}).decode()
        elif operation == 'otool':
            output = otool_output(self.entitlements) if self.entitlements is not None else ''
        elif operation == '-version':
            output = 'Xcode fixture'
        elif operation == 'list':
            output = json.dumps({'devices': {'runtime': [{'udid': DEVICE, 'name': self.name, 'state': 'Shutdown'}]}})
        Path(log).write_text(output)
        if observe is not None:
            observe()
        return subprocess.CompletedProcess(args, self.shutdown_code if operation == 'shutdown' else 0, output)


class BuildCommands(Commands):
    """Tauri and gen-patch steps succeed without Xcode; the build step produces the app artifact."""
    def __init__(self, app=None, **options):
        super().__init__(**options)
        self.app = app
        self.build_steps = []

    def __call__(self, args, *, timeout=1800, **options):
        args = list(map(str, args))
        if args[1] != 'ios' and args[0] not in ('bash', 'xcodegen'):
            return super().__call__(args, timeout=timeout, **options)
        self.build_steps.append((args, options['env']))
        if args[0] == 'xcodegen':
            self.overlay = json.loads((Path(options['cwd']) / args[args.index('--spec') + 1]).read_text())
            self.settings = self.overlay['targets']['tend-native_iOS']['settings']['base']
            self.build_entitlements = plistlib.loads(Path(self.settings['CODE_SIGN_ENTITLEMENTS[sdk=iphonesimulator*]']).read_bytes())
        if 'build' in args and self.app is not None:
            (self.app / 'app').write_text('artifact signed by Xcode')
        return subprocess.CompletedProcess(args, 0, '')


class AppearanceCommands(Commands):
    """Stateful device boundary; Swift readiness is written to the real command log."""
    def __init__(self, phases=None, primary=None, failure=None, readback=None, shutdown_after_test=True, restore_failure=None):
        super().__init__()
        self.phases = phases if phases is not None else [(0, 'light'), (1, 'dark'), (2, 'light'), (3, 'dark')]
        self.appearance, self.state, self.ready = 'light', 'Shutdown', False
        self.primary, self.failure, self.readback = primary, failure, readback
        self.shutdown_after_test, self.restore_failure = shutdown_after_test, restore_failure

    def __call__(self, args, **options):
        args = list(map(str, args))
        if args[:3] == ['xcrun', 'simctl', 'ui']:
            assert args[3] == DEVICE.upper()
            assert 0 < options['timeout'] <= 2
            if self.state != 'Booted' or not self.ready:
                raise RuntimeError('appearance service not ready')
            if len(args) == 6:
                if Path(options['log']).stem == 'appearance-restore' and self.restore_failure:
                    raise self.restore_failure
                if self.failure and args[5] == 'dark':
                    raise self.failure
                self.appearance = args[5]
            output = self.readback or self.appearance
            Path(options['log']).write_text(output)
            return subprocess.CompletedProcess(args, 0, output)
        if 'bootstatus' in args:
            assert args[3:] == [DEVICE.upper(), '-b']
            assert options['timeout'] == 10
            self.state, self.ready = 'Booted', True
        if 'boot' in args:
            assert args[-1] == DEVICE.upper()
            if self.state == 'Booted':
                raise RuntimeError('cannot boot a running device')
            self.state = 'Booted'
        if 'shutdown' in args:
            self.state, self.ready = 'Shutdown', False
        if 'list' in args:
            output = json.dumps({'devices': {'runtime': [{'udid': DEVICE, 'state': self.state}]}})
            Path(options['log']).write_text(output)
            return subprocess.CompletedProcess(args, 0, output)
        if 'test-without-building' in args:
            self.state, self.ready = 'Booted', True
            path = Path(args[args.index('-xctestrun') + 1])
            env = plistlib.loads(path.read_bytes())['Smoke']['EnvironmentVariables']
            nonce = env['TEND_QA_APPEARANCE_NONCE']
            log = Path(options['log'])
            log.write_text('test startup\n')
            try:
                for index, phase in self.phases:
                    marker = f'TEND_QA_APPEARANCE:{nonce}:{index}:{phase}\n'
                    # A partial log line must not trigger any command.
                    with log.open('a') as output:
                        output.write(marker[:20])
                    previous = self.appearance
                    options['observe']()
                    assert self.appearance == previous
                    with log.open('a') as output:
                        output.write(marker[20:])
                    options['observe']()
                if self.primary:
                    raise self.primary
                return subprocess.CompletedProcess(args, 0, '')
            finally:
                # xcodebuild may shut down its destination before returning.
                if self.shutdown_after_test:
                    self.state, self.ready = 'Shutdown', False
        return super().__call__(args, **options)


class HarnessBehavior(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.write('candidate/native/tend-shell/src/lib.rs', 'reviewed source')
        self.write('candidate/package.json', '{}')
        self.write('qa.tauri.json', '{"identifier":"dev.tend.qa.fixture"}')
        signing_inputs = harness.prepare_signing(self.root, BUNDLE)
        self.write('runner/LauncherSmoke.swift', 'original assertions')
        self.write('runner/project.json', '{}')
        self.app = self.root / 'candidate/native/tend-shell/gen/apple/build/arm64-sim/QA.app'
        self.write(str(self.app.relative_to(self.root) / 'app'), 'compiled app')
        (self.app / 'Info.plist').write_bytes(plistlib.dumps({'CFBundleIdentifier': 'dev.tend.qa.fixture',
            'CFBundleSupportedPlatforms': ['iPhoneSimulator'], 'CFBundleExecutable': 'app'}))
        products = self.root / 'derived/Build/Products'
        self.write('derived/Build/Products/Runner.app/runner', 'compiled assertions')
        (products / 'smoke.xctestrun').write_bytes(plistlib.dumps({
            '__xctestrun_metadata__': {'FormatVersion': 1}, 'Smoke': {
                'TestHostPath': '__TESTROOT__/Runner.app', 'TestBundlePath': '__TESTHOST__/PlugIns/Smoke.xctest'}}))
        self.manifest = {'bundleIdentifier': 'dev.tend.qa.fixture', 'app': str(self.app),
                         'runtime': 'runtime', 'deviceType': 'device', 'qaSigningSha256': signing_inputs}
        harness.record_build(self.root, self.manifest, 'app', harness.app_inputs(self.root), self.app, signing=SIGNING)
        harness.record_build(self.root, self.manifest, 'runner', harness.runner_inputs(self.root), products)

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    def prepare_app_stage(self):
        self.manifest['sourceSha256'] = harness.source_hashes(self.root / 'candidate')
        self.manifest['qaConfigSha256'] = harness.digest(self.root / 'qa.tauri.json')
        harness.persist_json(self.root / 'provenance.json', self.manifest)

    def run_native(self, commands, persist=None):
        return harness.run_native_test(self.root, self.manifest, {}, command=commands,
            persist=persist or harness.persist_json)

    def enable_probe(self):
        self.manifest['qaSigningSha256'] = harness.prepare_signing(self.root, BUNDLE,
            appearance_probe=Path(__file__).with_name('AppearanceProbe.mm'))
        self.manifest['qaProbeSha256'] = harness.tree_hashes(self.root / 'qa-probe')
        harness.record_build(self.root, self.manifest, 'app', harness.app_inputs(self.root), self.app, signing=SIGNING)

    def probe_commands(self, *, primary=None, payload=None, collection_failure=None, boot_failure=None):
        owner = self
        container = self.root / 'owned-container'
        row = {'timestampMs': 123, 'screenStyle': 2, 'windowStyle': 1, 'windowOverride': 0,
               'webViewStyle': 1, 'webViewOverride': 0, 'status': 'ok',
               'page': {'matchesDark': False, 'eventCount': 0, 'appearance': 'system', 'surface': '#ffffff'}}
        self.write('owned-container/Documents/tend-appearance-probe.jsonl',
                   payload if payload is not None else json.dumps(row) + '\n')
        class ProbeCommands(Commands):
            state = 'Shutdown'
            def __call__(self, args, **options):
                if 'bootstatus' in args:
                    owner.assertEqual(args[3:], [DEVICE.upper(), '-b'])
                    if boot_failure:
                        raise boot_failure
                    self.state = 'Booted'
                if 'get_app_container' in args:
                    if self.state != 'Booted':
                        raise RuntimeError('container unavailable while shut down')
                    owner.assertEqual(args, ['xcrun', 'simctl', 'get_app_container', DEVICE.upper(), BUNDLE, 'data'])
                    owner.assertEqual(options['timeout'], 10)
                    self.calls.append('get_app_container')
                    if collection_failure:
                        raise collection_failure
                    return subprocess.CompletedProcess(args, 0, str(container))
                if 'shutdown' in args and payload is None and collection_failure is None and boot_failure is None:
                    owner.assertEqual(len(list(owner.root.glob('attempt-*/appearance-probe.jsonl'))), 1)
                return super().__call__(args, **options)
        return ProbeCommands({'test-without-building': primary} if primary else None)

    def test_paired_run_refuses_missing_host_appearance_stimulus(self):
        self.manifest['mode'] = 'paired'
        with self.assertRaisesRegex(harness.HarnessFailure, 'appearance.*missing'):
            harness.run_native_test(self.root, self.manifest, {}, command=Commands(),
                                   pair_code='ABCDEF', form_factor='phone')

    def run_paired(self, commands):
        self.manifest['mode'] = 'paired'
        return harness.run_native_test(self.root, self.manifest, {}, command=commands,
                                       pair_code='ABCDEF', form_factor='phone')

    def test_live_appearance_phases_are_verified_then_restored_after_xcode_shutdown(self):
        commands = AppearanceCommands()
        result = self.run_paired(commands)
        self.assertEqual(result['status'], 'passed')
        self.assertEqual(result['appearanceStimulus'], {'applied': ['light', 'dark', 'light', 'dark'],
                                                       'original': 'light', 'restored': 'light'})
        self.assertEqual((commands.appearance, commands.state), ('light', 'Shutdown'))

    def test_restoration_uses_running_owned_device_without_reboot(self):
        commands = AppearanceCommands(shutdown_after_test=False)
        result = self.run_paired(commands)
        self.assertEqual(result['status'], 'passed')
        self.assertEqual((commands.appearance, commands.state), ('light', 'Shutdown'))

    def test_restoration_failure_cannot_turn_native_success_into_acceptance(self):
        failure = RuntimeError('appearance restoration refused')
        commands = AppearanceCommands(restore_failure=failure)
        with self.assertRaises(harness.HarnessFailure) as caught:
            self.run_paired(commands)
        self.assertIsNone(caught.exception.primary)
        self.assertEqual(caught.exception.cleanup_errors, [('appearance restoration', failure)])
        result = self.manifest['attempts'][-1]
        self.assertEqual((result['testStatus'], result['status']), ('passed', 'failed'))
        self.assertNotIn('restored', result['appearanceStimulus'])
        self.assertEqual(commands.state, 'Shutdown')

    def test_missing_duplicate_and_out_of_order_phases_fail_closed(self):
        for phases in ([], [(0, 'light')], [(1, 'dark')], [(0, 'light'), (0, 'light')],
                       [(0, 'light'), (1, 'dark'), (2, 'light'), (3, 'dark'), (3, 'dark')]):
            with self.subTest(phases=phases):
                commands = AppearanceCommands(phases)
                with self.assertRaisesRegex(harness.HarnessFailure, 'appearance'):
                    self.run_paired(commands)
                self.assertEqual(commands.state, 'Shutdown')
                self.assertEqual(commands.appearance, 'light')
                self.assertEqual(self.manifest['attempts'][-1]['status'], 'failed')

    def test_stimulus_timeout_and_readback_failure_preserve_cleanup(self):
        for options in ({'failure': subprocess.TimeoutExpired('simctl ui', 2)}, {'readback': 'dark'},
                        {'readback': 'invalid'}):
            with self.subTest(options=options):
                commands = AppearanceCommands(**options)
                with self.assertRaises(harness.HarnessFailure):
                    self.run_paired(commands)
                self.assertEqual(commands.state, 'Shutdown')
                self.assertEqual(self.manifest['attempts'][-1]['status'], 'failed')

    def test_native_failure_keeps_missing_stimulus_as_separate_cleanup_failure(self):
        primary = RuntimeError('pixel predicate failed')
        commands = AppearanceCommands([(0, 'light'), (1, 'dark')], primary=primary)
        with self.assertRaises(harness.HarnessFailure) as caught:
            self.run_paired(commands)
        self.assertIs(caught.exception.primary, primary)
        self.assertEqual([label for label, _ in caught.exception.cleanup_errors], ['appearance stimulus'])
        self.assertEqual((commands.appearance, commands.state), ('light', 'Shutdown'))

    def test_observer_work_counts_toward_command_deadline(self):
        log = self.root / 'deadline.log'
        pid_path = self.root / 'deadline-pid'
        script = f"import os,pathlib,time; pathlib.Path({str(pid_path)!r}).write_text(str(os.getpid())); time.sleep(30)"
        def observe():
            # Real subprocess work consumes the command's wall-clock allowance.
            subprocess.run([sys.executable, '-c', 'import time; time.sleep(0.2)'], check=True, timeout=2)
        with self.assertRaises(harness.HarnessFailure) as caught:
            harness.execute([sys.executable, '-c', script], cwd=self.root, env=os.environ,
                            log=log, timeout=0.1, observe=observe)
        self.assertIsInstance(caught.exception.primary, subprocess.TimeoutExpired)
        with self.assertRaises(ProcessLookupError):
            os.kill(int(pid_path.read_text()), 0)

    def test_wrong_nonce_and_unterminated_marker_cannot_complete_stimulus(self):
        for content in ('TEND_QA_APPEARANCE:other:0:light\n', 'TEND_QA_APPEARANCE:nonce:0:light'):
            with self.subTest(content=content):
                log = self.root / 'invalid-marker.log'
                log.write_text(content)
                commands = AppearanceCommands()
                def call(args, label, **options):
                    return commands(args, cwd=self.root, env={}, log=self.root / (label + '.log'), **options)
                stimulus = harness.AppearanceStimulus(log, 'nonce', DEVICE.upper(), call)
                with self.assertRaisesRegex(RuntimeError, 'appearance'):
                    stimulus()
                    stimulus.finish()
                self.assertEqual(commands.appearance, 'light')
                self.assertIsNone(stimulus.original)

    def test_execute_observes_actual_child_output_and_joins_on_observer_error(self):
        for malformed in (False, True):
            with self.subTest(malformed=malformed):
                log = self.root / 'child.log'
                state = self.root / 'appearance-state'
                state.write_text('light')
                def call(args, label, **options):
                    self.assertEqual(args[3], DEVICE.upper())
                    if len(args) == 6:
                        state.write_text(args[-1])
                    return subprocess.CompletedProcess(args, 0, state.read_text())
                stimulus = harness.AppearanceStimulus(log, 'nonce', DEVICE.upper(), call)
                phases = [(0, 'light'), (1, 'dark'), (2, 'light'), (3, 'dark')]
                if malformed:
                    phases.append((3, 'dark'))
                script = "import os,time; print(os.getpid(),flush=True); " + "; ".join(
                    f"print('TEND_QA_APPEARANCE:nonce:{index}:{phase}',flush=True)" for index, phase in phases)
                if malformed:
                    script += '; time.sleep(30)'
                    with self.assertRaises(harness.HarnessFailure):
                        harness.execute([sys.executable, '-c', script], cwd=self.root, env=os.environ,
                                        log=log, timeout=3, observe=stimulus)
                else:
                    harness.execute([sys.executable, '-c', script], cwd=self.root, env=os.environ,
                                    log=log, timeout=3, observe=stimulus)
                    stimulus.finish()
                    self.assertEqual(state.read_text(), 'dark')
                pid = int(log.read_text().splitlines()[0])
                with self.assertRaises(ProcessLookupError):
                    os.kill(pid, 0)

    def test_probe_is_opt_in_and_project_source_and_bytes_are_bound(self):
        self.assertNotIn('qaProbe', harness.app_inputs(self.root))
        self.assertNotIn('sources', json.loads((self.root / 'qa-project.json').read_text())['targets']['tend-native_iOS'])
        self.enable_probe()
        project = json.loads((self.root / 'qa-project.json').read_text())
        self.assertEqual(project['targets']['tend-native_iOS']['sources'], [
            {'path': str(self.root / 'qa-probe/AppearanceProbe.mm'), 'compilerFlags': '-fobjc-arc'}])
        self.assertEqual(self.manifest['builds']['app']['inputs']['qaProbe'], self.manifest['qaProbeSha256'])
        for mutation in ('edit', 'remove'):
            with self.subTest(mutation=mutation):
                path = self.root / 'qa-probe/AppearanceProbe.mm'
                previous = path.read_bytes()
                if mutation == 'edit':
                    path.write_text('changed native probe')
                else:
                    path.unlink()
                commands = Commands()
                with self.assertRaisesRegex(RuntimeError, 'drift'):
                    self.run_native(commands)
                self.assertEqual(commands.calls, [])
                path.write_bytes(previous)

    def test_prepared_probe_tamper_refuses_before_build(self):
        self.enable_probe()
        self.prepare_app_stage()
        self.write('qa-probe/AppearanceProbe.mm', 'different source')
        commands = Commands()
        with self.assertRaisesRegex(RuntimeError, 'probe input drift'):
            harness.run_stage('app', self.root, command=commands)
        self.assertEqual(commands.calls, [])

    def test_probe_collects_before_shutdown_on_pass_and_red(self):
        self.enable_probe()
        for primary in (None, RuntimeError('native palette is red')):
            with self.subTest(primary=primary):
                commands = self.probe_commands(primary=primary)
                if primary:
                    with self.assertRaises(harness.HarnessFailure) as caught:
                        self.run_native(commands)
                    self.assertIs(caught.exception.primary, primary)
                    self.assertEqual(caught.exception.cleanup_errors, [])
                else:
                    self.run_native(commands)
                evidence = self.manifest['attempts'][-1]
                self.assertEqual(commands.calls[-3:], ['get_app_container', 'shutdown', 'list'])
                artifact = evidence['appearanceProbe']
                path = Path(artifact['path'])
                self.assertEqual(artifact['sha256'], harness.digest(path))
                self.assertEqual(artifact['rows'], 1)
                self.assertEqual(path.stat().st_mode & 0o777, 0o600)
                path.unlink()

    def test_probe_recovery_boot_failure_retains_test_failure_and_still_shuts_down(self):
        self.enable_probe()
        primary = RuntimeError('palette failed')
        commands = self.probe_commands(primary=primary, boot_failure=subprocess.TimeoutExpired('boot', 10))
        with self.assertRaises(harness.HarnessFailure) as caught:
            self.run_native(commands)
        self.assertIs(caught.exception.primary, primary)
        self.assertEqual([label for label, _ in caught.exception.cleanup_errors],
                         ['appearance device readiness', 'appearance probe collection'])
        self.assertEqual(commands.calls[-2:], ['shutdown', 'list'])

    def test_probe_failure_keeps_primary_and_still_shuts_down(self):
        self.enable_probe()
        primary = RuntimeError('native test failed')
        commands = self.probe_commands(primary=primary, collection_failure=OSError('container unavailable'))
        with self.assertRaises(harness.HarnessFailure) as caught:
            self.run_native(commands)
        self.assertIs(caught.exception.primary, primary)
        self.assertEqual([label for label, _ in caught.exception.cleanup_errors], ['appearance probe collection'])
        self.assertEqual(commands.calls[-2:], ['shutdown', 'list'])
        self.assertEqual(self.manifest['attempts'][-1]['status'], 'failed')

    def test_probe_rejects_symlinked_documents_with_valid_records(self):
        self.enable_probe()
        payload = json.dumps({'timestampMs': 123, 'screenStyle': 2, 'windowStyle': 1,
                              'windowOverride': 0, 'webViewStyle': 1, 'webViewOverride': 0,
                              'status': 'no-webview'}) + '\n'
        commands = self.probe_commands(payload=payload)
        documents = self.root / 'owned-container/Documents'
        outside = self.root / 'outside-documents'
        documents.rename(outside)
        documents.symlink_to(outside, target_is_directory=True)
        with self.assertRaises(harness.HarnessFailure) as caught:
            self.run_native(commands)
        self.assertIsNone(caught.exception.primary)
        self.assertEqual([label for label, _ in caught.exception.cleanup_errors], ['appearance probe collection'])
        self.assertEqual(commands.calls[-2:], ['shutdown', 'list'])
        self.assertEqual(self.manifest['attempts'][-1]['status'], 'failed')
        self.assertNotIn('appearanceProbe', self.manifest['attempts'][-1])
        self.assertEqual(list(self.root.glob('attempt-*/appearance-probe.jsonl')), [])
        self.assertEqual((outside / 'tend-appearance-probe.jsonl').read_text(), payload)

    def test_probe_rejects_private_fields_and_oversized_or_missing_records(self):
        self.enable_probe()
        for payload in ('', 'x' * 262145, json.dumps({'url': 'private-url'}) + '\n', '{}\n' * 121, ' ' * 4097 + '{}\n'):
            with self.subTest(size=len(payload)):
                commands = self.probe_commands(payload=payload)
                with self.assertRaises(harness.HarnessFailure):
                    self.run_native(commands)
                self.assertEqual(commands.calls[-2:], ['shutdown', 'list'])
                self.assertNotIn('appearanceProbe', self.manifest['attempts'][-1])
                self.assertEqual(list(self.root.glob('attempt-*/appearance-probe.jsonl')), [])

    def test_qa_bootstrap_flavor_is_exact_and_bound_before_launch(self):
        original = 'const RELAY_ORIGIN = "https://tend-relay.tend-relay.workers.dev";\n'
        self.write('candidate/apps/mobile/bootstrap/index.html', original)
        self.write('candidate/apps/mobile/bootstrap/pair-url.js', 'unchanged companion')
        flavor = harness.prepare_bootstrap(self.root, 'http://127.0.0.1:49152')
        self.assertEqual((self.root / 'candidate/apps/mobile/bootstrap/index.html').read_text(), original)
        self.assertIn('"http://127.0.0.1:49152"', (self.root / 'qa-bootstrap/index.html').read_text())
        self.assertEqual(flavor['origin'], 'http://127.0.0.1:49152')
        harness.record_build(self.root, self.manifest, 'app', harness.app_inputs(self.root), self.app, signing=SIGNING)
        self.write('qa-bootstrap/pair-url.js', 'changed companion')
        commands = Commands()
        with self.assertRaisesRegex(RuntimeError, 'input drift'):
            self.run_native(commands)
        self.assertEqual(commands.calls, [])

    def test_bootstrap_rejects_non_loopback_and_ambiguous_replacement(self):
        self.write('candidate/apps/mobile/bootstrap/index.html', 'no deployment literal')
        for origin in ('https://example.com', 'http://localhost:1234', 'http://127.0.0.1:1234/path',
                       'http://user@127.0.0.1:1234', 'http://127.0.0.1:1234?x=1'):
            with self.subTest(origin=origin), self.assertRaises(ValueError):
                harness.prepare_bootstrap(self.root, origin)
        with self.assertRaisesRegex(RuntimeError, 'exactly one'):
            harness.prepare_bootstrap(self.root, 'http://127.0.0.1:49152')
        self.assertFalse((self.root / 'qa-bootstrap').exists())

    def test_pairing_secret_is_ephemeral_and_device_override_does_not_mutate_manifest(self):
        owner = self
        class PairingCommands(AppearanceCommands):
            def __call__(self, args, **options):
                if 'test-without-building' in args:
                    path = Path(args[args.index('-xctestrun') + 1])
                    spec = plistlib.loads(path.read_bytes())
                    owner.assertEqual(spec['Smoke']['EnvironmentVariables']['TEND_QA_PAIR_CODE'], 'ABCD EFGH')
                    owner.assertEqual(path.stat().st_mode & 0o777, 0o600)
                    self.spec = path
                if 'create' in args:
                    owner.assertEqual(args[-2], 'phone-device')
                return super().__call__(args, **options)
        commands = PairingCommands()
        self.manifest['mode'] = 'paired'
        result = harness.run_native_test(self.root, self.manifest, {}, command=commands,
            pair_code='ABCD EFGH', device_type='phone-device', form_factor='phone')
        self.assertEqual(result['status'], 'passed')
        self.assertEqual(result['deviceType'], 'phone-device')
        self.assertEqual(self.manifest['deviceType'], 'device')
        self.assertFalse(commands.spec.exists())
        self.assertNotIn('ABCD EFGH', (self.root / 'provenance.json').read_text())

    def test_tampering_refuses_before_any_external_command(self):
        mutations = ['candidate/native/tend-shell/src/lib.rs', 'candidate/new-source.ts', 'qa.tauri.json',
                     str((self.app / 'app').relative_to(self.root)), 'runner/LauncherSmoke.swift',
                     'runner/project.json', 'derived/Build/Products/Runner.app/runner',
                     'qa.entitlements', 'qa-project.json']
        for name in mutations:
            with self.subTest(path=name):
                path = self.root / name
                previous = path.read_bytes() if path.exists() else None
                self.write(name, 'changed')
                commands = Commands()
                with self.assertRaisesRegex(RuntimeError, 'drift'):
                    self.run_native(commands)
                self.assertEqual(commands.calls, [])
                if previous is None:
                    path.unlink()
                else:
                    path.write_bytes(previous)

    def test_generated_source_outputs_do_not_invalidate_build(self):
        self.write('candidate/native/tend-shell/gen/apple/generated.swift', 'generated')
        harness.verify_test_inputs(self.root, self.manifest)

    def test_unsigned_app_binding_refuses_before_simulator_creation(self):
        self.manifest['builds']['app'].pop('signing')
        commands = Commands()
        with self.assertRaisesRegex(RuntimeError, 'signing'):
            self.run_native(commands)
        self.assertNotIn('create', commands.calls)

    def test_missing_or_wrong_runtime_identity_refuses_before_simulator_creation(self):
        invalid = [None, {}, ENTITLEMENTS | {'application-identifier': 'dev.tend.qa.other'},
                   ENTITLEMENTS | {'keychain-access-groups': ['dev.tend.qa.other']},
                   ENTITLEMENTS | {'keychain-access-groups': [BUNDLE, 'dev.tend.qa.other']}]
        for entitlements in invalid:
            with self.subTest(entitlements=entitlements):
                commands = Commands(entitlements=entitlements)
                with self.assertRaisesRegex(RuntimeError, 'signing'):
                    self.run_native(commands)
                self.assertNotIn('create', commands.calls)

    def test_invalid_signature_refuses_before_simulator_creation(self):
        commands = Commands({'--verify': subprocess.CalledProcessError(1, 'codesign')})
        with self.assertRaises(subprocess.CalledProcessError):
            self.run_native(commands)
        self.assertNotIn('create', commands.calls)

    def test_signing_provenance_drift_refuses_before_any_command(self):
        self.manifest['builds']['app']['signing'] = SIGNING | {'identifier': 'dev.tend.qa.other'}
        commands = Commands()
        with self.assertRaisesRegex(RuntimeError, 'signing binding drift'):
            self.run_native(commands)
        self.assertEqual(commands.calls, [])

    def test_signing_identity_drift_during_creation_refuses_launch_and_cleans_device(self):
        class DriftingCommands(Commands):
            def __call__(self, args, **options):
                result = super().__call__(args, **options)
                if self.calls[-1] == 'create':
                    self.entitlements = ENTITLEMENTS | {'keychain-access-groups': ['dev.tend.qa.other']}
                return result
        commands = DriftingCommands()
        with self.assertRaises(harness.HarnessFailure) as caught:
            self.run_native(commands)
        self.assertIn('signing', str(caught.exception.primary))
        self.assertNotIn('test-without-building', commands.calls)
        self.assertEqual(commands.calls[-2:], ['shutdown', 'list'])

    def test_app_build_signs_with_only_private_simulator_inputs_before_binding_artifact(self):
        self.prepare_app_stage()
        commands = BuildCommands(app=self.app)
        harness.run_stage('app', self.root, command=commands)
        self.assertEqual(len([args for args, _ in commands.build_steps if 'build' in args]), 1)
        for args, env in commands.build_steps:
            with self.subTest(step=args[:2]):
                self.assertNotIn('--no-sign', args)
                self.assertNotIn('XCODE_XCCONFIG_FILE', env)
                self.assertNotIn('APPLE_DEVELOPMENT_TEAM', env)
        self.assertEqual(plistlib.loads((self.root / 'qa.entitlements').read_bytes()), ENTITLEMENTS)
        self.assertEqual([args[:2] for args, _ in commands.build_steps], [
            [str(self.root / 'candidate/node_modules/.bin/tauri'), 'ios'], ['bash', '-c'],
            ['xcodegen', 'generate'], [str(self.root / 'candidate/node_modules/.bin/tauri'), 'ios']])
        self.assertIn('init', commands.build_steps[0][0])
        self.assertIn('build', commands.build_steps[-1][0])
        self.assertEqual(commands.build_entitlements, ENTITLEMENTS)
        self.assertEqual(commands.overlay['include'], ['project.yml'])
        self.assertEqual(commands.overlay, json.loads((self.root / 'qa-project.json').read_text()))
        self.assertEqual(commands.settings, {
            'CODE_SIGN_IDENTITY[sdk=iphonesimulator*]': '-',
            'CODE_SIGN_STYLE[sdk=iphonesimulator*]': 'Manual',
            'CODE_SIGNING_ALLOWED[sdk=iphonesimulator*]': 'YES',
            'CODE_SIGNING_REQUIRED[sdk=iphonesimulator*]': 'YES',
            'DEVELOPMENT_TEAM[sdk=iphonesimulator*]': '',
            'PROVISIONING_PROFILE[sdk=iphonesimulator*]': '',
            'PROVISIONING_PROFILE_SPECIFIER[sdk=iphonesimulator*]': '',
            'CODE_SIGN_ENTITLEMENTS[sdk=iphonesimulator*]': str(self.root / 'qa.entitlements')})
        binding = json.loads((self.root / 'provenance.json').read_text())['builds']['app']
        self.assertEqual(binding['signing'], SIGNING)
        self.assertEqual(binding['artifacts']['app'], harness.digest(self.app / 'app'))
        self.assertEqual(binding['inputs']['qaSigning']['qa.entitlements'], harness.digest(self.root / 'qa.entitlements'))

    def test_project_generation_cancellation_cannot_build_or_leave_success_binding(self):
        self.prepare_app_stage()
        cancellation = KeyboardInterrupt('cancel generation')
        class CancelledGeneration(BuildCommands):
            def __call__(self, args, **options):
                if args[0] == 'xcodegen':
                    raise cancellation
                return super().__call__(args, **options)
        commands = CancelledGeneration()
        with self.assertRaises(KeyboardInterrupt) as caught:
            harness.run_stage('app', self.root, command=commands)
        self.assertIs(caught.exception, cancellation)
        self.assertFalse(any('build' in args for args, _ in commands.build_steps))
        self.assertNotIn('app', json.loads((self.root / 'provenance.json').read_text())['builds'])

    def test_bad_build_signature_cannot_leave_a_successful_app_binding(self):
        self.prepare_app_stage()
        with self.assertRaisesRegex(RuntimeError, 'signing'):
            harness.run_stage('app', self.root, command=BuildCommands(entitlements=None))
        self.assertNotIn('app', json.loads((self.root / 'provenance.json').read_text())['builds'])

    def test_app_environment_cannot_import_real_signing_credentials(self):
        keys = ['IOS_CERTIFICATE', 'IOS_CERTIFICATE_PASSWORD', 'IOS_MOBILE_PROVISION',
                'APPLE_API_KEY', 'APPLE_API_ISSUER', 'APPLE_API_KEY_PATH']
        inherited = {key: 'unrelated credential' for key in keys}
        inherited.update(APPLE_DEVELOPMENT_TEAM='real team', XCODE_XCCONFIG_FILE='unrelated config', PATH='kept')
        env = harness.app_build_env(inherited)
        self.assertTrue(all(key not in env for key in keys))
        self.assertNotIn('APPLE_DEVELOPMENT_TEAM', env)
        self.assertNotIn('XCODE_XCCONFIG_FILE', env)
        self.assertEqual(env['PATH'], 'kept')
        self.assertEqual(inherited['APPLE_DEVELOPMENT_TEAM'], 'real team')

    def test_prepared_signing_change_refuses_before_build_commands(self):
        self.prepare_app_stage()
        self.write('qa-project.json', 'CODE_SIGN_IDENTITY = unrelated identity')
        commands = Commands()
        with self.assertRaisesRegex(RuntimeError, 'signing input drift'):
            harness.run_stage('app', self.root, command=commands)
        self.assertEqual(commands.calls, [])

    def test_stages_cannot_overwrite_each_others_build_bindings(self):
        with harness.stage_lock(self.root):
            with self.assertRaisesRegex(RuntimeError, 'Another stage'):
                with harness.stage_lock(self.root):
                    self.fail('second stage acquired the same run')
        with harness.stage_lock(self.root):
            pass

    def test_build_refuses_input_change_during_compilation(self):
        before = harness.runner_inputs(self.root)
        self.write('runner/LauncherSmoke.swift', 'edited during compilation')
        with self.assertRaisesRegex(RuntimeError, 'drift'):
            harness.record_build(self.root, self.manifest, 'runner', before, self.root / 'derived/Build/Products')

    def test_manifest_failure_after_create_still_cleans_owned_device(self):
        calls = []
        def persist(path, value):
            calls.append(path)
            if len(calls) == 1:
                raise OSError('first manifest write failed')
            harness.persist_json(path, value)
        commands = Commands()
        with self.assertRaises(harness.HarnessFailure) as caught:
            self.run_native(commands, persist)
        self.assertIn('first manifest', str(caught.exception.primary))
        self.assertEqual(commands.calls[-2:], ['shutdown', 'list'])
        self.assertEqual(self.manifest['attempts'][-1]['status'], 'failed')
        saved = json.loads((self.root / 'provenance.json').read_text())
        self.assertEqual(saved['attempts'][-1]['status'], 'failed')

    def test_primary_and_all_cleanup_failures_are_retained(self):
        primary = RuntimeError('native test failed')
        commands = Commands({'test-without-building': primary, 'shutdown': OSError('shutdown denied'),
                             'list': OSError('list denied')})
        writes = []
        def persist(path, value):
            writes.append(path)
            if len(writes) > 1 and path.name == 'provenance.json':
                raise OSError('final manifest write failed')
            harness.persist_json(path, value)
        with self.assertRaises(harness.HarnessFailure) as caught:
            self.run_native(commands, persist)
        self.assertIs(caught.exception.primary, primary)
        self.assertEqual(commands.calls[-2:], ['shutdown', 'list'])
        self.assertEqual([label for label, _ in caught.exception.cleanup_errors], ['shutdown', 'list', 'manifest'])
        self.assertEqual(self.manifest['attempts'][-1]['status'], 'failed')
        self.assertEqual(json.loads(writes[-1].read_text())['status'], 'failed')

    def test_cleanup_failure_after_pass_records_failed_overall(self):
        commands = Commands({'shutdown': subprocess.TimeoutExpired('shutdown', 30)})
        with self.assertRaises(harness.HarnessFailure):
            self.run_native(commands)
        evidence = self.manifest['attempts'][-1]
        self.assertEqual(evidence['testStatus'], 'passed')
        self.assertEqual(evidence['status'], 'failed')
        self.assertEqual(evidence['shutdownState'], 'Shutdown')

    def test_already_shutdown_is_success_after_state_verification(self):
        evidence = self.run_native(Commands(shutdown_code=149))
        self.assertEqual(evidence['status'], 'passed')
        self.assertEqual(evidence['shutdownState'], 'Shutdown')

    def test_version_timeout_does_not_create_simulator(self):
        commands = Commands({'-version': subprocess.TimeoutExpired('version', 30)})
        with self.assertRaises(subprocess.TimeoutExpired):
            self.run_native(commands)
        self.assertEqual(commands.calls[-1], '-version')
        self.assertNotIn('create', commands.calls)

    def test_tampering_during_creation_refuses_launch_and_cleans_device(self):
        owner = self
        class MutatingCommands(Commands):
            def __call__(self, args, **options):
                result = super().__call__(args, **options)
                if self.calls[-1] == 'create':
                    (owner.app / 'app').write_text('changed after initial verification')
                return result
        commands = MutatingCommands()
        with self.assertRaises(harness.HarnessFailure) as caught:
            self.run_native(commands)
        self.assertIn('artifact drift', str(caught.exception.primary))
        self.assertNotIn('test-without-building', commands.calls)
        self.assertEqual(commands.calls[-2:], ['shutdown', 'list'])

    def test_process_timeout_preserves_primary_when_termination_and_join_fail(self):
        primary = subprocess.TimeoutExpired('native command', 1)
        class Process:
            pid = 1234
            def __init__(self):
                self.waits = []
            def wait(self, timeout):
                self.waits.append(timeout)
                if len(self.waits) == 1:
                    raise primary
                raise subprocess.TimeoutExpired('join', timeout)
        process = Process()
        signals = []
        def signal_group(pid, sig):
            signals.append((pid, sig))
            raise PermissionError('signal refused')
        with self.assertRaises(harness.HarnessFailure) as caught:
            harness.execute(['fixture'], cwd=self.root, env={}, log=self.root / 'process.log', timeout=1,
                            spawn=lambda *args, **kwargs: process, signal_group=signal_group)
        self.assertIs(caught.exception.primary, primary)
        self.assertEqual(len(caught.exception.cleanup_errors), 4)
        self.assertEqual(process.waits, [1, 10, 10])
        self.assertEqual(len(signals), 2)

    def test_uncertain_creation_cleans_only_exact_owned_name(self):
        commands = Commands({'create': subprocess.TimeoutExpired('create', 30)})
        with self.assertRaises(harness.HarnessFailure) as caught:
            self.run_native(commands)
        self.assertIsInstance(caught.exception.primary, subprocess.TimeoutExpired)
        self.assertEqual(commands.calls[-3:], ['list', 'shutdown', 'list'])
        self.assertEqual(self.manifest['attempts'][-1]['simulator'], DEVICE)


if __name__ == '__main__':
    unittest.main()
