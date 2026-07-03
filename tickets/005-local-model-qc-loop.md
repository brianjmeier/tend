# TICKET-005: Free local-model QC loop

**Status:** backlog
**Label:** P1
**Area:** contexts
**Depends on:** —
**Created:** 2026-06-22

## Summary

Run the agent sessions exercised during QC against a local model on the Pi
(ollama, small Gemma e.g. `gemma3:4b`) so end-to-end runs are free/local and do
not spend API credits. Mirrors the existing free/local-model QC pattern.

## Context

- The local model is what the *sessions under test* talk to; independent of the
  app's normal session model.
- Enables tickets 003 and 004 to run repeatedly at zero cost.

## Acceptance criteria

- [ ] Documented way to point a context's session model at the local ollama
      endpoint for QC runs.
- [ ] Confirm the exact model tag pulled on the Pi.
- [ ] A QC run completes a real turn (PR babysit or a trivial working session)
      against the local model with captured output.

## Notes

- Keep this QC-only; production sessions still use their configured models.
