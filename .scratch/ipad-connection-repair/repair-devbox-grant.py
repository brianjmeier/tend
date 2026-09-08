"""Preview by default. --apply adds one public iPad grant with a backup.

Run as the devbox account over SSH. The user must approve --apply because it
changes device authorization and briefly restarts the existing Tend service.
"""

import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile

ROOT = Path('/home/brian_theoai_ai/.local/share/dev.michiadas.tend/state')
GATEWAY = ROOT / 'gateway.json'
UNIT = 'dev.michiadas.tend.daemon.service'
GRANT = {
    'id': 'c20c86ee-bc26-40e0-8975-aca343048058',
    'name': 'iPad',
    'credential': {
        'kind': 'publicKey',
        'jwk': {
            'kty': 'EC', 'crv': 'P-256',
            'x': 'erM1pBkG-RZylYlVYzQb9r4HdWEoCAmjuE0bvCnToPw',
            'y': 'dC0R_5AaL0eyaXZp9gtG-cT0FZc5Xh-FRbUw7hNm-co',
        },
    },
    'pairedAt': '2026-09-08T13:25:53.343Z',
}


def revised(document):
    if document.get('enabled') is not True or 'home' in document:
        raise RuntimeError('Expected an enabled machine gateway without home authority.')
    devices = document.get('devices')
    if not isinstance(devices, list):
        raise RuntimeError('Invalid device inventory.')
    matches = [item for item in devices if item.get('id') == GRANT['id']]
    if matches:
        if len(matches) != 1 or matches[0].get('credential') != GRANT['credential']:
            raise RuntimeError('Device ID already has different authority.')
        return document
    return {**document, 'devices': [*devices, GRANT]}


def read_gateway():
    if ROOT.is_symlink() or ROOT.resolve() != ROOT:
        raise RuntimeError('The state directory must be canonical.')
    info = GATEWAY.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid():
        raise RuntimeError('The gateway must be an account-owned regular file.')
    if info.st_mode & 0o077 or info.st_size > 1024 * 1024:
        raise RuntimeError('The gateway must be private and bounded.')
    raw = GATEWAY.read_bytes()
    document = json.loads(raw)
    return raw, document, revised(document)


def systemctl(*args):
    return subprocess.run(['systemctl', '--user', *args], check=True, text=True,
                          capture_output=True, timeout=60).stdout.strip()


def main():
    if sys.argv[1:] not in ([], ['--apply']):
        raise RuntimeError('Use no arguments for preview, or --apply after approval.')
    raw, before, after = read_gateway()
    print(json.dumps({
        'mode': 'apply' if sys.argv[1:] else 'preview',
        'deviceId': GRANT['id'],
        'existingDevicesPreserved': len(before['devices']),
        'resultingDeviceCount': len(after['devices']),
        'gatewaySha256': hashlib.sha256(raw).hexdigest(),
        'service': UNIT,
        'serviceState': systemctl('show', UNIT, '--property=ActiveState', '--value'),
    }), flush=True)
    if not sys.argv[1:] or after is before:
        return
    if systemctl('show', UNIT, '--property=ActiveState', '--value') != 'active':
        raise RuntimeError('Expected the existing service to be active.')
    # A successful stop joins the daemon, so no in-memory gateway writer races
    # this replacement. Read again after stopping to preserve its final writes.
    systemctl('stop', UNIT)
    try:
        if systemctl('show', UNIT, '--property=MainPID', '--value') != '0':
            raise RuntimeError('The service did not stop.')
        raw, before, after = read_gateway()
        backup = ROOT / 'gateway.json.before-ipad-repair-20260908T132553Z'
        fd = os.open(backup, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(fd, 'wb') as handle:
            handle.write(raw)
            handle.flush()
            os.fsync(handle.fileno())
        fd, temporary = tempfile.mkstemp(prefix='.gateway-ipad-', dir=ROOT)
        try:
            with os.fdopen(fd, 'w') as handle:
                json.dump(after, handle, separators=(',', ':'))
                handle.write('\n')
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temporary, GATEWAY)
            directory_fd = os.open(ROOT, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(directory_fd)
            finally:
                os.close(directory_fd)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)
        print(json.dumps({'backup': str(backup), 'deviceAdded': GRANT['id']}), flush=True)
    finally:
        systemctl('start', UNIT)
    print(json.dumps({'serviceState': systemctl('show', UNIT, '--property=ActiveState', '--value')}))


if __name__ == '__main__':
    main()
