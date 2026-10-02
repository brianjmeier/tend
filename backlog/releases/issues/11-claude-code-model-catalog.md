# REL-11 — Settings › Agents lists Claude Code's models without a conversation

ID: REL-11
Status: done
Type: task
Created: 2026-10-02
Project: releases
Spec: none

## Why

Brian, 2026-10-02: "The model catalog for Claude Code doesn't load so you cannot set a default model." Settings › Agents › Every machine › Default › default model shows "No model catalog is available for Claude Code without starting a conversation." So a default model (and a station's model) can't be chosen for Claude Code from Settings.

## What

The model picker lists Claude Code's models before any conversation exists, on every machine that runs it, and a choice there sticks as the default.

## How

Find how the catalog is learned today (`apps/daemon/src/conversations/resting-model-catalog.ts`, `managed-model-discovery.ts`, `program-palette.ts`) and give Claude Code a way to describe its models at rest, as Pi already does. Personal choices stay configuration ([no personal config in core]); core only learns the list.

## Comments

2026-10-02: Done in d891e8a85 (with 60542c84b for naming). A station only learned the catalogs of the programs it declared, and Settings reads the first station that offers Claude Code, which usually declares only Pi. The shipped Claude Code it offered therefore had no catalog. Every offered program that can describe its models is now learned once per machine from its own no-prompt exchange (Claude Code's initialize answer). The catalog is shared by every station that offers the program, refreshed hourly, and asked again within a minute after a failure. Discovery, clock and timers are injected. The rows are named as the composer names them, so there is no bare "Default".
