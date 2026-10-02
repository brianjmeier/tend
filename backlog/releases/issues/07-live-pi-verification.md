# REL-07 — The live Pi verification scripts work again

ID: REL-07
Status: done
Type: task
Created: 2026-10-02
Project: releases
Spec: none

## Why

`tooling/verification/live-pi.ts` gets no model on its first transcript read, and `live-pi-guidance.ts` reports "configured program unavailable", on Pi 0.85.1 and on 1.0 alike (Q14 in [REL-05](05-merge-night-qa-20261002.md)). They are the only checks that run a real Pi, so Pi upgrades ship unproven.

## What

Both scripts pass against the installed Pi (1.0 on the custom core). Find what drifted in Tend and fix it there.

## How

Reproduce with the real binary; compare with `packages/tend/src/pi-transport.ts` and `apps/daemon/src/conversations/program-availability.ts`.

## Comments

- 2026-10-02 (agent): Pi was never the cause; the scripts drifted from Tend. `live-pi.ts` read `transcript.model`/`thinkingLevel` and configured with `{thinkingLevel}`; both now live in `program.settings` (`model`, `effort`) and `sessions.configure {setting, value}`. Its inline program also never reached the revive, which derives the launch from the station's catalog, so the revive ran stock `pi` (model `unknown/unknown`); the station now declares the probe's `pi(...)`. `live-pi-guidance.ts` called `ConversationHost.revive(id)` without the program a configured-agent record requires ("configured program unavailable"); it passes it now. `live-pi-scope.ts` needed `world.root/bin` (the acceptance world stopped making it) and `sessionCapabilities` grants for its fixture actions. All three pass against Pi 1.0.0. None needs the LiteLLM key: all run `--offline` and send no prompt.
