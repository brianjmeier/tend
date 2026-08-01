import { join } from "node:path"
import type { ContextEnvironment } from "tend"
import { createPiPersonalSubscriptionContextBuilderAdapter } from "../pi-personal-subscription/profile"

/**
 * The program Tend's Context Builder runs, which is a decision Tend does not
 * make. This directory is the whole mechanism: copy it to
 * `~/.config/tend/profiles/context-builder/` and the "Create context" button
 * starts the agent named here; leave it out and the button says, honestly,
 * that no builder is installed.
 *
 * The default export may be the adapter itself, or — as here — a function
 * given the same environment a context factory receives. Tend hands it
 * `stateDirectory`, so the conversation's history lands under the same state
 * root every other durable thing does rather than at a guessed platform home.
 *
 * `launch` is called once per builder session with the interview prompt Tend
 * composes, and returns the command to run. Everything about which agent that
 * is — the model, the extension, the themes — lives in the sibling profile
 * this imports, reached by the ordinary relative import a context uses for the
 * same file.
 */
export default (tend: ContextEnvironment) =>
  createPiPersonalSubscriptionContextBuilderAdapter({
    sessionRoot: join(tend.stateDirectory("context-builder"), "sessions"),
  })
