"""Exercise an isolated running desktop install, its signed updater and the next launch."""
import concurrent.futures
import contextlib
import http.client
import http.server
import json
import os
from pathlib import Path
import platform
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from home_requests import asker, requests_of
from personal_upgrade import edit_toolkit, require_edited_toolkit

MAC = sys.platform == 'darwin'
APP = 'Tend.app' if MAC else 'Tend'
BIN = 'Contents/MacOS' if MAC else 'bin'
SHARE = 'Contents/Resources' if MAC else 'share/tend'


def version(value):
    if not re.fullmatch(r'(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)', value):
        raise ValueError('invalid release version')
    return tuple(map(int, value.split('.')))


def build(bundle, expected):
    found = subprocess.check_output([bundle / BIN / 'tend-daemon', '--version'], text=True, timeout=30).strip()
    if not re.fullmatch(re.escape(expected) + r'\+[0-9a-f]{12}', found):
        raise ValueError(f'expected {expected}, found {found}')
    return found


def request(data, method, path, body=None):
    connection = http.client.HTTPConnection('tend.local', timeout=5)
    try:
        connection.sock = socket.socket(socket.AF_UNIX)
        connection.sock.settimeout(5)
        connection.sock.connect(str(data / 'daemon.sock'))
        token = (data / 'credentials/app').read_text().strip()
        connection.request(method, path, None if body is None else json.dumps(body),
                           {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token})
        response = connection.getresponse()
        if response.status != 200:
            raise RuntimeError(f'{path} returned {response.status}')
        return json.loads(response.read())
    finally:
        connection.close()


def until(check, what, child, timeout=60):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if child.poll() is not None:
            raise RuntimeError(f'{what} exited early ({child.returncode})')
        try:
            if check():
                return
        except (OSError, http.client.HTTPException):
            pass
        time.sleep(.1)
    raise TimeoutError(what)


@contextlib.contextmanager
def running(command, root):
    with subprocess.Popen(command, cwd=root, stdin=subprocess.DEVNULL) as child:
        try:
            yield child
        finally:
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(10)
                except subprocess.TimeoutExpired:
                    child.kill()


def forward(source, destination, inspect):
    try:
        while True:
            data = source.recv(65536)
            if not data:
                break
            inspect(data)
            destination.sendall(data)
    except OSError:
        pass
    finally:
        with contextlib.suppress(OSError):
            destination.shutdown(socket.SHUT_WR)


def bridge(client, data, ready):
    # Only the window uses this socket. Seeing its authenticated data stream
    # succeed proves the embedded page ran, even on versions without test hooks.
    with client, socket.socket(socket.AF_UNIX) as upstream:
        upstream.connect(str(data / 'daemon.sock'))
        asked = bytearray()
        def remember(chunk):
            if len(asked) < 128:
                asked.extend(chunk[:128])
        heard = bytearray()
        def received(chunk):
            if len(heard) < 256:
                heard.extend(chunk[:256])
            if asked.startswith(b'GET /v1/data/stream ') and heard.startswith(b'HTTP/1.1 200 '):
                ready.set()
        reader = threading.Thread(target=forward, args=(client, upstream, remember), daemon=True)
        reader.start()
        forward(upstream, client, received)


def systemctl(args):
    return subprocess.check_output(args, text=True, timeout=30)


@contextlib.contextmanager
def user_service(root, command, profile, execute, readlink, wait):
    if (not re.fullmatch(r'/tmp/tend-upgrade-[a-z0-9_]+', str(root)) or profile['HOME'] != str(root)
            or command[0] != root / 'Tend/bin/tend-daemon'):
        raise ValueError('Expected a disposable Linux fixture')
    unit = root.name + '.service'
    properties = 'Transient,WorkingDirectory,MainPID,Restart,NRestarts,SubState,ExecMainCode,ExecMainStatus'

    def status():
        text = execute(['systemctl', '--user', 'show', '--no-pager', '--property=' + properties, unit])
        state = dict(line.split('=', 1) for line in text.splitlines())
        if state.get('Transient') != 'yes' or state.get('WorkingDirectory') != str(root):
            raise RuntimeError('Refusing to control an unrelated user service')
        return state

    class Daemon:
        def __init__(self, state, restarts):
            self.pid = int(state['MainPID'])
            self.restarts = restarts
            self.verify(state)

        def verify(self, state):
            if (state['Restart'] != 'always' or state['SubState'] != 'running' or
                    int(state['NRestarts']) != self.restarts or self.pid <= 0 or int(state['MainPID']) != self.pid):
                raise RuntimeError(f'Unexpected service restart in {unit}: {state}')
            if readlink(f'/proc/{self.pid}/exe') != str(command[0]):
                raise RuntimeError(f'{unit} is running a different executable')

        def poll(self):
            self.verify(status())

    def restarted(window):
        exited = False
        def ready():
            nonlocal exited
            state = status()
            if state['SubState'] == 'auto-restart':
                if state['ExecMainCode'] != '1' or state['ExecMainStatus'] != '0':
                    raise RuntimeError('The previous daemon did not exit cleanly')
                exited = True
            if state['SubState'] != 'running' or state['NRestarts'] == '0':
                return False
            if not exited or int(state['MainPID']) == first.pid:
                raise RuntimeError('Did not observe a clean automatic restart')
            return True
        wait(ready, 'systemd restart of ' + unit, window)
        second = Daemon(status(), 1)
        print(f'{unit} restarted once from PID {first.pid} to PID {second.pid}.', flush=True)
        return second

    # A lost SSH session must not leave a Restart=always unit running indefinitely.
    execute(['systemd-run', '--user', '--collect', '--unit=' + unit, '--service-type=exec',
             '--property=Restart=always', '--property=RestartSec=2', '--property=RuntimeMaxSec=10min',
             '--property=StartLimitIntervalSec=30min', '--property=StartLimitBurst=2',
             '--working-directory=' + str(root),
             *['--setenv=' + key + '=' + value for key, value in profile.items()], '--', *command])
    try:
        first = Daemon(status(), 0)
        yield first, restarted
    finally:
        status()
        execute(['systemctl', '--user', 'stop', unit])


@contextlib.contextmanager
def supervisor(root, command):
    with contextlib.ExitStack() as stack:
        first = stack.enter_context(running(command, root))
        stopped = threading.Event()
        def restart():
            first.wait()
            if not stopped.is_set():
                return stack.enter_context(running(command, root))
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(restart)
            def restarted(_window):
                daemon = future.result(timeout=60)
                if first.returncode != 0 or daemon is None or daemon.pid == first.pid:
                    raise RuntimeError('The service did not retire and restart cleanly')
                return daemon
            try:
                yield first, restarted
            finally:
                stopped.set()
                if first.poll() is None:
                    first.kill()


@contextlib.contextmanager
def desktop(root, expected, daemon):
    binary = root / APP / BIN
    data = root / 'data'
    with socket.socket(socket.AF_UNIX) as listener:
        until(lambda: request(data, 'GET', '/v1/health')['build'] == expected, 'daemon ' + expected, daemon)
        proxy = root / 'window'
        proxy.mkdir(exist_ok=True)
        credentials = proxy / 'credentials'
        if not credentials.is_symlink():
            credentials.symlink_to(data / 'credentials')
        path = proxy / 'daemon.sock'
        if path.exists():
            path.unlink()
        listener.bind(str(path))
        listener.listen(16)
        listener.settimeout(.2)
        ready = threading.Event()
        stopped = threading.Event()
        def listen():
            while not stopped.is_set():
                try:
                    client, _ = listener.accept()
                except socket.timeout:
                    pass
                else:
                    threading.Thread(target=bridge, args=(client, data, ready), daemon=True).start()
        thread = threading.Thread(target=listen, daemon=True)
        thread.start()
        try:
            with running([binary / 'tend-window', '--under', proxy], root) as window:
                until(ready.is_set, 'rendered desktop ' + expected, window)
                print('Window connected to ' + expected, flush=True)
                yield window
        finally:
            stopped.set()
            thread.join(2)


@contextlib.contextmanager
def feed(archive, target, manifest):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == '/latest.json':
                manifest['platforms'][target]['url'] = f'http://127.0.0.1:{self.server.server_port}/update'
                body = json.dumps(manifest).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            elif self.path == '/update':
                self.send_response(200)
                self.send_header('Content-Length', str(archive.stat().st_size))
                self.end_headers()
                with archive.open('rb') as stream:
                    shutil.copyfileobj(stream, self.wfile)
            else:
                self.send_error(404)
    with http.server.HTTPServer(('127.0.0.1', 0), Handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield str(server.server_port)
        finally:
            server.shutdown()
            thread.join()


def exercise(root, old, new, previous, version_name, driver, systemd, asked):
    profile = dict(HOME=str(root), TMPDIR=str(root), XDG_CONFIG_HOME=str(root / 'config'),
                   XDG_DATA_HOME=str(root / 'share'), XDG_CACHE_HOME=str(root / 'cache'),
                   XDG_STATE_HOME=str(root / 'state'), PATH=os.environ['PATH'])
    if not MAC:
        # A WebKit subprocess can still write Mesa shaders after the test window exits.
        profile['MESA_SHADER_CACHE_DISABLE'] = 'true'
    os.environ.update(profile)
    (root / 'disposable').touch()
    target = 'darwin-aarch64' if MAC else 'linux-' + platform.machine()
    shutil.copytree(old / APP, root / APP, symlinks=True)
    before = build(root / APP, previous)
    after = build(new / APP, version_name)
    archive = new / 'update.tar.gz'
    signed = (new / 'signature').is_file()
    if systemd != (signed and not MAC):
        raise ValueError('The signed Linux rehearsal requires a real systemd user service')
    if signed:
        key = (old / 'pubkey').read_text().strip()
        manifest = json.loads((new / 'latest.json').read_text())
        offered = manifest['platforms'][target]
        if offered['signature'] != (new / 'signature').read_text().strip():
            raise ValueError('The feed differs from the detached signature')
        if manifest['version'] != version_name or manifest['notes'] != after:
            raise ValueError('The release manifest does not match the installed candidate')
    else:
        key, signature = subprocess.check_output([driver, 'sign-fixture', archive], text=True, timeout=90).splitlines()
        manifest = {'version': version_name, 'notes': after, 'platforms': {target: {'signature': signature}}}
    data = root / 'data'
    marker = {'key': 'upgrade probe', 'value': secrets.token_hex(24)}
    app = root / APP
    resources = app / SHARE
    command = [app / BIN / 'tend-daemon', '--under', data, '--worktrees', root / 'worktrees',
               '--code', resources / 'code', '--ships', resources / 'ships']
    service = user_service(root, command, profile, systemctl, os.readlink, until) if systemd else supervisor(root, command)
    with service as (first, restarted):
        with desktop(root, before, first) as window:
            old_ask = asker(request, data, asked['old'])
            saved = old_ask('keep', marker)
            if saved['kind'] != 'done':
                raise RuntimeError('old daemon did not persist the test value')
            edited = edit_toolkit(root, data, old_ask, until, first, version(previous))
            with feed(archive, target, manifest) as port:
                proof = '--systemd' if systemd else str(first.pid)
                subprocess.run([driver, root, previous, after, port, key, proof], check=True, timeout=420)
                daemon = restarted(window)
            if window.poll() is not None:
                raise RuntimeError('the original window crashed during the update')
        if build(root / APP, version_name) != after:
            raise RuntimeError('installed the wrong build')
        with desktop(root, after, daemon) as window:
            new_ask = asker(request, data, asked['new'])
            restored = new_ask('kept', {'key': marker['key']})
            if restored['value'] != marker['value'] or window.poll() is not None or daemon.poll() is not None:
                raise RuntimeError('the application did not preserve the original profile')
            require_edited_toolkit(edited, data, new_ask, until, daemon)
    if not MAC and build(root / (APP + '.previous'), previous) != before:
        raise RuntimeError('The previous Linux app did not survive the new launch')
    print(f'Upgraded {before} to {after} on {target} and read back the previous value.')


def main(old, new, previous, version_name, driver, *args):
    if args not in ((), ('--systemd',)):
        raise ValueError('Unexpected desktop upgrade options')
    if version(previous) >= version(version_name):
        raise ValueError('The proposed version must advance')
    for path in (Path(old) / APP, Path(new) / APP, Path(new) / 'update.tar.gz', Path(driver)):
        if not path.is_absolute() or not path.exists():
            raise ValueError(f'missing fixture: {path}')
    asked = {'old': requests_of(Path(old).resolve()), 'new': requests_of(Path(new).resolve())}
    with tempfile.TemporaryDirectory(prefix='tend-upgrade-', dir='/tmp') as folder:
        exercise(Path(folder).resolve(), Path(old).resolve(), Path(new).resolve(), previous, version_name, Path(driver).resolve(), bool(args), asked)


if __name__ == '__main__':
    main(*sys.argv[1:])
