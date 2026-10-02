# REL-07 — The live Pi verification scripts work again

ID: REL-07
Status: ready-for-agent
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
