# Saved code

## Gardens, 4 December 2026

The station app left main on 20 Nov, and with it everything SC-01 to SC-10 were written for: sessions, kits, scarves, sprouts and monitors. Brian, 4 Dec, still wants saved code. SC-01 to SC-10 are closed as wontfix ("station app retired"), each with a line naming what replaced it, and what is still wanted is restated in Gardens' terms: a Tendy's named program with arguments, run through the gate, as the Tendy's own resource.

| ID | Ticket | Blocked by |
|---|---|---|
| SC-11 | [A Tendy saves a named program and runs it again with new arguments, every call judged as its own](issues/11-a-tendy-saves-a-named-program-and-runs-it-again.md) | — |
| SC-12 | [The person sees what a Tendy saved and what its listeners are doing](issues/12-the-person-sees-what-a-tendy-saved.md) | SC-11 for the saved half |
| SC-13 | [A saved program outlives its Tendy only as a tool in the person's folder, on his press](issues/13-a-saved-program-outlives-its-tendy-only-on-his-press.md) | SC-11 |

Below is the station era's record, as it was.

Spec: [Saved code as a Tend primitive](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1), written 2026-10-23 from
`backlog/tendy-path/saved-code-brief.md`.

A session saves a small piece of code once and runs it again with new
arguments: a renderer, a gather, a check. The code calls Tend through the
session's own tools. It is disposable: it goes when the session is archived,
it is never station source, and no other session runs it until the person
locks it into a kit with a press.

The recommendation, as amended on 26 Oct: Tend keeps the record (a session
resource next to boards) and runs it with `code.run` in its own isolate, a
child process with a sealed realm and a judged bridge, so every call it makes is judged exactly
as the session's own: by the checker where one gates the session's program,
and always by Tend's grants. Monitor checks run on the same isolate. No code
mode or mod is needed.

## Rulings (Brian, 25 Oct)

SC-Q1 core · SC-Q2 archive only · SC-Q3 chip and page, monitors on the same page · SC-Q4 sprout or Tendy proposes, Brian locks · SC-Q5 every monitor command is judged · SC-Q6 kinds fixed at save · SC-Q7 no sharing before lock · SC-Q8 "reload station tool" meant stations.load as a workaround; saved code is for temporary, one-session code.

## Amendment (Brian, 26 Oct)

Running is Tend's job too: `code.run` executes a saved program in a Tend-owned isolate whose only binding, `tools`, goes through the Tend door as the session and is judged by its gate. No program needs a code mode or the Claude Code mod; one source runs the same on every program. SC-10 (the isolate) comes first, then SC-03 as amended, then the guidance says one thing to every program.

## Tickets

| ID | Ticket | Depends on |
|---|---|---|
| SC-01 | [Pi sessions are told that codemode keeps code as well as cursors](issues/01-pi-guidance-names-saved-code.md) | — |
| SC-02 | [Saved code is a session resource Tend keeps, next to the session's boards](issues/02-saved-code-is-a-session-resource.md) | — (SC-Q1 ruled: core) |
| SC-03 | [Both code modes run saved code by name, through the session's own permission gate](issues/03-code-modes-run-saved-code.md) | SC-02 |
| SC-04 | [Brian sees what a session saved and what its monitors are doing](issues/04-saved-code-is-visible.md) | SC-02 |
| SC-05 | [Locking a session's saved code copies its exact bytes into a kit, on the person's press](issues/05-lock-saved-code-into-a-kit.md) | SC-02, TP-03 |
| SC-06 | [A locked render is a board component filled from station state, with no model per refresh](issues/06-locked-render-is-a-board-component.md) | SC-05, TP-07, TP-11 |
| SC-07 | [A locked check is a monitor the scarf gives each of its sprouts](issues/07-locked-check-is-a-scarf-monitor.md) | SC-05, TP-06, SC-08 |
| SC-08 | [A monitor's commands meet the same permission gate as its Worker's own](issues/08-monitor-commands-meet-the-gate.md) | — (SC-Q5 ruled: yes) |
| SC-10 | [A monitor's check runs in an isolate that reaches only api](issues/10-monitor-checks-run-in-an-isolate.md) | SC-08; before SC-07 |
| SC-09 | [tool_code's saved snippets are not a second mechanism for the same job](issues/09-one-saved-code-mechanism.md) | SC-03 (setup repo) |

Built 26 Oct on the branch: SC-01 (superseded by SC-03), SC-02, SC-04, SC-08, with the follow-ups 1522bf14b..30b2d13b2; SC-10, the isolate (39ce89d07, a5a5d0284, 9519bbfd0, 80cde9daa, 37b48834b; the OS boundary 61fa32e9a was reverted on Brian's word: out of scope); SC-03 as amended, `code.run` (4776684b8, e1cdf50fe, fb6d3fb33, 4724f2690, bf1805e49, a00fd4142, 9d6127940). Hand-off: `UPKEEP-HANDOFF.md`.

Build order: SC-01 today; SC-02, SC-03 and SC-04 together; SC-08 whenever
Brian rules on SC-Q5; SC-05 after TP-03; SC-06 and SC-07 last.
