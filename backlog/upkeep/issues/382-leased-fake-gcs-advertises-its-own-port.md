# UPK-382 — A leased database's fake GCS advertises its own port, so resumable uploads stay on the lease's emulator

ID: UPK-382
Status: done
Type: bug
Created: 2026-11-08
Project: upkeep

## Why

R-520 (report 235). Since UPK-381 each Pantry lease runs its own fake GCS on its own port, but Pantry's compose override (`stations/pantry/kinds/storage.ts` `storageOverrideOf`) only moved the nginx `fake-gcs` service's published port. The monorepo's `fake-gcs-backend` kept its hardcoded `-external-url http://127.0.0.1:4443` and `-public-host 127.0.0.1:4443`, so every resumable-upload session URL named the shared emulator, which does not hold the session. Dashboard integration tests on THE-7166 and THE-7167 got 404s and only passed when rerun against the shared 4443.

## What

- A storage companion may declare `advertise: { service, command }`: plain data that travels in the lease ask, where `{url}` and `{host}` in the command stand for the lease's `http://127.0.0.1:<port>` and `127.0.0.1:<port>`. `lib/pantry-protocol.ts` accepts it only for a service other than the companion's own and a non-empty command of text.
- `storageOverrideOf` writes `command: !override` for that service beside the existing ports override. A companion without `advertise` gets the same override as before.
- The monorepo adapter declares `fake-gcs-backend`'s full command, with `-external-url {url}` and `-public-host {host}`. Workers pass `advertise` through in the lease ask.
- `docker/fake-gcs/nginx.conf` in the monorepo passes `Host $http_host` through and never rewrites `Location` or names 4443 apart from its own `listen` inside the container, so the backend's flags are all that need changing.
- Pantry runs `storage.up` whenever a lease's database starts (new, woken or reset). A lease already running keeps its old emulator until then; Pantry does not restart a running companion.

## Comments

- Manual check on the devbox: compose up of the monorepo's fake GCS with the generated override on 54399 ran `fake-gcs-backend` with `-external-url http://127.0.0.1:54399 -public-host 127.0.0.1:54399`, and the bucket list answered 200 on 54399. The resumable initiate POST itself was not run: the devbox's command policy refuses curl writes.
- Landed in the commit carrying `R-520 · UPK-382`.
