# REL-09 — The setup and the installed app read stations/, not contexts/

ID: REL-09
Status: ready-for-agent
Type: task
Created: 2026-10-02
Project: releases
Spec: none

## Why

Brian, 2026-10-02, on the merge-night mirror decision to keep the setup directory named `contexts/`: "create a followup to change this to stations/". The daemon and Settings still read `~/.config/tend/contexts` (Settings › Stations shows `/Users/brianmeier/.config/tend/contexts`) and the setup still mirrors tend's `stations/<x>` into `brian-setup/tend/contexts/<x>`.

## What

- `brian-setup/tend/contexts/` becomes `brian-setup/tend/stations/` in ai-sharing.
- `~/.config/tend/stations` points at it, and the daemon reads it as the stations directory; the old `contexts` link goes once nothing reads it.
- The mirror maps `stations/<x>` to `stations/<x>`.
- Remote stations on dev-brian keep their identity and history across the move.

## How

This is the installed half of the station rename: do it as or with [ST-32](../../stations/issues/32-installed-station-cutover.md) (proved rollback), and leave [ST-34](../../stations/issues/34-retire-context-aliases.md) to retire the aliases after. Brian runs the cutover on his daily driver; never touch `~/.config/tend` from a task.

## Comments

2026-10-02 — Prepared and dry-run with ST-32: `tooling/maintenance/cutover-stations-directory.ts`. The tend side needed no daemon change; the run steps, the dry-run evidence and the station-load trap are in [ST-32's comments](../../stations/issues/32-installed-station-cutover.md#comments).
