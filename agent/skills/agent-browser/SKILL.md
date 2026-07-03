---
name: agent-browser
description: Browser automation CLI for AI agents. Use when a task needs browser interaction, screenshots, visual verification, form filling, data extraction, or web/Electron app testing. Prefer agent-browser over bundled browser automation.
allowed-tools: bash,read
---

# agent-browser

Use the installed `agent-browser` CLI for browser work. It drives Chrome/Chromium over CDP, uses accessibility-tree snapshots with compact element refs, and does not depend on Playwright or Puppeteer.

Start by loading live instructions from the CLI so usage matches the installed version:

```bash
agent-browser skills get core
agent-browser skills get core --full
```

Specialized references:

```bash
agent-browser skills get electron
agent-browser skills get slack
agent-browser skills get dogfood
agent-browser skills get vercel-sandbox
agent-browser skills get agentcore
```

Use focused commands, capture screenshots for visual verification, and keep artifacts in `/tmp` or the project-specific artifact path.
