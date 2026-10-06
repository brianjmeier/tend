# Tend verification map

This is the maintained source for Tend's initial browser verification coverage.
Read a feature file before driving it. The first three features cover real
station requests, navigation/search and board gestures; native attachments,
provider conversations, phone pairing and SSH remain separate verification work.

## Baseline preconditions

- Read `AGENTS.md` and the architecture and SDK documentation relevant to the feature first.
- Use the skill's `run` or `serve` wrapper with already installed dependencies.
- `serve` has two empty stations: Verification requester and Verification
  receiver. It provides a new URL, Unix socket, state and browser storage per run.
- Set `TEND_VERIFY_MANIFEST` to that live run's printed `launch.json` path.
- Require the wrapper's doctor before driving. Never use the daily app's socket.
- The board recipe has its own visual fixture and server, documented in its file.
- If using borrowed dependencies, keep `serve` alive while running another
  script that needs them. Other generated launches refuse its dependency lock.

## Driving conventions

- Prefer accessible roles/names; use SVG `data-*` handles for board geometry.
- Do not submit a mutation through an internal setter to replace the user path.
- Record the action, resulting screen, ARIA state and independent durable read.
- Record which entry points were driven. Never call a skipped path verified.
- User-only CLI calls use the helper's explicit socket and credential handling.
- Close every browser you create in `finally`; stop only the instance you own.
- Keep evidence through cleanup. Copy board output before another scenario run
  overwrites its shared scenario directory.

## Features

| Feature | Recipe | Initial status |
| --- | --- | --- |
| Station requests | [requests.md](requests.md) | Executed against real renderer, RPC and durable state |
| Navigation and search | [navigation.md](navigation.md) | Source-grounded recipe; broader path proof still required |
| Drawing on a board | [boards.md](boards.md) | Existing executable mouse/touch/pen recipes; not run by the request smoke |

The index describes coverage, not a whole-product pass. The generator requires
one feature to be executed; the request smoke supplies that proof. Record each
future run's build, feature, entry points, evidence path and limitations with
the change that required it.
