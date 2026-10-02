# REL-11 — Settings › Agents lists Claude Code's models without a conversation

ID: REL-11
Status: ready-for-agent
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
