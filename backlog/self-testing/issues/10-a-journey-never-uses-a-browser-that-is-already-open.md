ID: QA-10
Status: done
Landed: 6ad89fa5e
Type: bug
Created: 2026-12-23
Project: self-testing

# A journey never uses a browser that is already open

**Why**: On Linux, `bun run test journeys` asks for "chrome", and Bun then first
looks for a Chrome that runs with remote debugging on. If the person's own
Chrome does, the journey opens a window in it, clicks and types there. A Mac
uses WebKit and is not affected.

**What**: A journey always starts a browser of its own, as the browser tests do.

**How to verify**: in a container with a stand-in Chrome that listens for debugging, run a
journey: nothing connects to it.
