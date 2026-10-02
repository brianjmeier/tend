# REL-10 — Settings › Agents says what the "own" account is

ID: REL-10
Status: done
Type: task
Created: 2026-10-02
Project: releases
Spec: none

## Why

Brian, 2026-10-02, looking at Settings › Agents: "What is own there?" The account picker on every program and station row offers `own`, and each program lists an `own · your own` row (`packages/renderer/src/shell/AgentSettings.tsx`, `OWN_ACCOUNT = "own"`). It means: no Tend-managed account, so the program runs on whatever sign-in it already has on that machine (for Claude Code, the login in `~/.claude`). Nothing on screen says that.

## What

The surface explains itself without a footnote: name the choice by what it is (for example the machine's own sign-in, with the signed-in identity when the program can report it), and keep added accounts beside it in the same words.

## Comments

- 2026-10-02: Done in 0a8e145da (fix(settings): the default's program menu offers what any machine runs). The account rows, the account chip and its menu say "This machine's sign-in" for the wire value "own"; no signed-in identity, since the wire carries none.
