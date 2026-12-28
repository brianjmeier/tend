ID: ASK-6
Status: done
Landed: 41c49ec721
Type: feature
Created: 2026-12-24
Project: asks
Reports: a3406e1d286a15f91b569646baf264e4eebb763b382954afeb3d2dd91d30262a

# Deleting an ended Tendy needs no agent

**Why**: The card that asks to delete an ended Tendy existed only if an
agent remembered to ask for it, and the person's answer woke that agent with
nothing left to do.

**What**:

- When a Tendy is ended, Tend itself asks the person to delete or keep it,
  several on one card. The answer is carried out by code, with no letter and
  no turn.
- Keep is remembered. Nothing is deleted without a press.

**How to verify**:

- End two Tendies: one card names both. Delete all deletes them and starts
  no turn.
- Keep one and restart: its card does not come back.
