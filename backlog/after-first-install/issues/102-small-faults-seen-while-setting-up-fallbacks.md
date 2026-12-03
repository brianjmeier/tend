ID: AFTER-102
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Small faults seen while setting up fallbacks on 0.1.22

**Why**: Seen by eye on the installed 0.1.22 on 30 Nov while his fallbacks were set up through Settings. None blocks him; each is a moment where the app did something a person would not expect.

**What**: One fix each. Escape does not close the model picker (only its own close press does). A turn held on "until you sign in" is not asked again when the Tendy is set to follow the garden's fallbacks; the message has to be sent again. A conversation that was scrolled up does not come down to a message the person just sent. The whole Fallbacks group draws a focus outline after a model is added. A security block keeps the fallback model for the rest of the conversation, where he said "If at any time cc comes back ... we go back". A role's map wins over a garden's, so "the Reviewer's garden ... never on cc" holds only while no role has a map.

**How it is proved**: A test or a browser check per line, written when it is taken.

**Ref**: AFTER-101.

## Comments
