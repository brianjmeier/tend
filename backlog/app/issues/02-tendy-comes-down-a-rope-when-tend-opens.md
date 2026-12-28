ID: APP-2
Status: done
Landed: f1729be1e5
Type: feature
Created: 2026-12-25
Project: app
Reports: eb80bb43e1bfef41b8918a5e9864001bf577e2431fdf5372f1c1ad1a9323d0e9

# Tendy comes down a rope when Tend opens

**Why**: The first screen was a still sprout and one line, the same whether
Tend was connecting or stuck.

**What**:

- Tendy comes down from the top edge and lands in its own corner, then the
  rest eases in.
- When connecting takes longer, Tendy hangs on the rope and a line says what
  Tend waits for. A reload and a reconnect show no drop. With reduced motion
  Tendy stands in its corner.

**How to verify**:

- A quick start, a slow one, a failed one and reduced motion, at phone,
  tablet and desktop size.
