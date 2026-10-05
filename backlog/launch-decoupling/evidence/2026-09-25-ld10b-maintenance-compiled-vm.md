# LD-10b compiled Linux maintenance proof — 2026-09-25

Branch: `codex/ld10b-linux-maintenance`. VM: isolated OrbStack
`tend-ld10b-proof`, Debian 12 amd64, systemd 252, user UID 501. No host mount
or installed Tend state was used. All VM fixtures live under the unique
`/home/brianmeier/tend-maint-*-v1-*` paths below.

## Exact safe artifact

Built with `bun run build:mobile` then `bun run build:sidecar`.
`native/tend-shell/binaries/tend-linux-x64.artifact.json` declares:

| Artifact | SHA-256 | Bytes |
| --- | --- | ---: |
| Linux runtime | `091ca0bd3608eb585b0748b27d4db8e44685ecdb23ea838ef115a391a5b99d1b` | 81,327,584 |
| Phone-only bundle | `97fec9fbc9419fc5d83380495612cade9730094a7254ce2e133d1c271f5cde0e` | 454,217 |

The runtime was decompressed, transferred by stdin, and hash-verified inside
the VM before execution:

```sh
gzip -dc native/tend-shell/binaries/tend-bun-linux-x64.gz > /private/tmp/tend-bun-maint-v1-091ca0bd
shasum -a 256 /private/tmp/tend-bun-maint-v1-091ca0bd
orb -m tend-ld10b-proof sh -c 'cat > /home/brianmeier/tend-bun-maint-v1-091ca0bd' < /private/tmp/tend-bun-maint-v1-091ca0bd
orb -m tend-ld10b-proof sha256sum /home/brianmeier/tend-bun-maint-v1-091ca0bd
orb -m tend-ld10b-proof chmod 700 /home/brianmeier/tend-bun-maint-v1-091ca0bd
```

Both hashes were `091ca0bd3608eb585b0748b27d4db8e44685ecdb23ea838ef115a391a5b99d1b`.
With owner-private test files, this exact runtime returned:

```text
activation-intent read: missing-v1
probe-artifact: tend-phone-probe-artifact-v1
phone-files-prove (saved pin 44tal743eigeumlb6rerfh3jdsh47k2u): phone-files-proved-v1
phone-files-prove (different pin): exit 1, maintenance refused
```

The read-only proof used:

```sh
orb -m tend-ld10b-proof /home/brianmeier/tend-bun-maint-v1-091ca0bd --managed-phone-maintenance-v1 activation-intent read /home/brianmeier/tend-maint-v1-264d60eb /home/brianmeier/tend-maint-v1-264d60eb/managed-phone-activation-v1.intent 501 0000000000000000000000000000000000000000000000000000000000000000 0
orb -m tend-ld10b-proof /home/brianmeier/tend-bun-maint-v1-091ca0bd --managed-phone-maintenance-v1 probe-artifact /home/brianmeier/tend-maint-v1-264d60eb/active 501 97fec9fbc9419fc5d83380495612cade9730094a7254ce2e133d1c271f5cde0e 454217
orb -m tend-ld10b-proof /home/brianmeier/tend-bun-maint-v1-091ca0bd --managed-phone-maintenance-v1 phone-files-prove /home/brianmeier/tend-maint-files-v1-af52db36/state 501 44tal743eigeumlb6rerfh3jdsh47k2u < /private/tmp/tend-maint-vm-fixtures-af52/expected.json
```

The final launcher exits naturally after maintenance output. A synthetic
owner-private marker of **1,099,900 bytes** was transferred into the VM under
`/home/brianmeier/tend-maint-large-v1-091ca0bd/`. Its original SHA-256 was
`549878571bff34c3ee057640baeb9376b023130d185c16334eec2fe507cf5c88`.
The compiled `activation-intent read` stdout had exactly 1,099,900 bytes and
the same SHA-256:

```sh
orb -m tend-ld10b-proof /home/brianmeier/tend-bun-maint-v1-091ca0bd --managed-phone-maintenance-v1 activation-intent read /home/brianmeier/tend-maint-large-v1-091ca0bd /home/brianmeier/tend-maint-large-v1-091ca0bd/managed-phone-activation-v1.intent 501 0000000000000000000000000000000000000000000000000000000000000000 0 > /private/tmp/tend-maint-large-output-v1-091ca0bd
shasum -a 256 /private/tmp/tend-maint-large-output-v1-091ca0bd /private/tmp/tend-maint-large-marker-v1-091ca0bd
wc -c /private/tmp/tend-maint-large-output-v1-091ca0bd /private/tmp/tend-maint-large-marker-v1-091ca0bd
```

## Real user-manager command shape

Before the post-clear remote cleanup was rejected by automatic approval
review, an earlier compiled build (`e423b1b2…`) was tested with a bounded
dummy transient unit under a separate VM fixture root. `systemd-run --user
--collect --service-type=exec` started
`tend-phone-probe-69fd456940970fec-aaaaaaaaaaaaaaaa-11111111111111111111111111111111.service`
with `Restart=no`, `RuntimeMaxSec=60s`, `TimeoutStopSec=5s`, and
`KillMode=control-group`. The `systemctl --user show` output included:

```text
Restart=no
MainPID=3114
ExecStart={ path=/home/brianmeier/tend-maint-unit-v1-264d60eb/active/runtime ; argv[]=/home/brianmeier/tend-maint-unit-v1-264d60eb/active/runtime /home/brianmeier/tend-maint-unit-v1-264d60eb/active/phone-probe.mjs --state-directory /home/brianmeier/tend-maint-unit-v1-264d60eb/state --machine-id brian@dev.internal --activation-intent-path /home/brianmeier/tend-maint-unit-v1-264d60eb/managed-phone-activation-v1.intent --control-socket-path /tmp/tend-daemon-501/phone-probe-11111111111111111111111111111111.sock --maximum-seconds 45 ; ignore_errors=no ; ... }
Environment=TEND_MACHINE_PHONE_PROBE_INTENT_SHA256=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa TEND_MACHINE_PHONE_PROBE_ARTIFACT_SHA256=f99ab9f0ce9f7a823c807ccddb79616c441d2b9c5e8f59381347842505f6ba56
KillMode=control-group
ActiveState=active
```

For the final parser run before that rejection, the verified `e423b1b2…`
launcher was copied to the fixture's `active/runtime` and a second uniquely
named bounded unit (`…-22222222222222222222222222222222.service`) was started:

```sh
orb -m tend-ld10b-proof systemd-run --user --collect --service-type=exec --unit=tend-phone-probe-69fd456940970fec-aaaaaaaaaaaaaaaa-22222222222222222222222222222222.service --property=Restart=no --property=RuntimeMaxSec=60s --property=TimeoutStopSec=5s --property=KillMode=control-group --property=NoNewPrivileges=yes --property=UMask=0077 --setenv=TEND_MACHINE_PHONE_PROBE_INTENT_SHA256=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa --setenv=TEND_MACHINE_PHONE_PROBE_ARTIFACT_SHA256=f99ab9f0ce9f7a823c807ccddb79616c441d2b9c5e8f59381347842505f6ba56 -- /home/brianmeier/tend-maint-unit-v1-264d60eb/active/runtime /home/brianmeier/tend-maint-unit-v1-264d60eb/active/phone-probe.mjs --state-directory /home/brianmeier/tend-maint-unit-v1-264d60eb/state --machine-id brian@dev.internal --activation-intent-path /home/brianmeier/tend-maint-unit-v1-264d60eb/managed-phone-activation-v1.intent --control-socket-path /tmp/tend-daemon-501/phone-probe-22222222222222222222222222222222.sock --maximum-seconds 45
orb -m tend-ld10b-proof /home/brianmeier/tend-bun-maint-v1-e423b1b2 --managed-phone-maintenance-v1 recovery-drain tend-phone-probe-69fd456940970fec-aaaaaaaaaaaaaaaa- /home/brianmeier/tend-maint-unit-v1-264d60eb/active/runtime /home/brianmeier/tend-maint-unit-v1-264d60eb/active/phone-probe.mjs /home/brianmeier/tend-maint-unit-v1-264d60eb/state brian@dev.internal /home/brianmeier/tend-maint-unit-v1-264d60eb/managed-phone-activation-v1.intent /tmp/tend-daemon-501 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
```

The compiled `recovery-drain` operation returned `transient-inert-v1`; a
subsequent `systemctl --user list-units --all --type=service --plain
--no-legend` listed only `dbus.service`. The final safe binary was **not**
used for another remote stop after the approval rejection. The stopped dummy
unit was bounded and collected; this evidence tests the systemd property
parser, not a product activation.

The earlier compiled binary also answered a typed `transient-binding` on an
owner-private `phone-probe-<token>.sock` and `inert-binding` on a separate
owner-private `tend.sock` (`inert-v1`). Those fixture units were stopped and
their test sockets removed. The final safe binary retains these named
handlers; its source tests and type gate pass.

## Local gates and limit

The focused launcher, intent, file, gateway publisher, recovery SSH, and
maintenance tests passed **33/33**. `bun run check-types`, `bun run
check-deps`, and the static test rejecting `--eval` in every audited active
runtime constructor passed. The allowlist rejects unknown operations; it
does not execute caller-supplied code. The post-clear pinned-file retirement
handler was removed from source and the final artifact after automatic
approval review rejected that destructive cleanup. Phone access remains off.
