---
name: skills-sh
description: Proactively discover and install skills from skills.sh when the current task would benefit from specialized knowledge
autoload: true
license: MIT
compatibility: opencode, claude-code, codex
---

# skills.sh — Proactive Skill Discovery

## When to Use

Proactively search skills.sh when you recognize the current task involves:

- A specific framework/library (React, Next.js, Tailwind, etc.)
- A specialized domain (accessibility, security, performance, design systems)
- A workflow pattern you don't have deep expertise in

**Do NOT search** for basic tasks you already handle well.

## Process

### 1) Identify skill need from context

From the current conversation, identify:

- The domain/framework in use
- What specialized knowledge would help
- 2-5 search keywords

### 2) Search skills.sh

```bash
# Quick search via web
site:skills.sh <keywords>
```

Evaluate candidates by:

- Description fit to your current need
- Install count (tie-breaker)
- Target environment (coding agent, not marketing/etc.)

Install as many skills as needed to cover the task. Avoid near-duplicates.

### 3) Install

```bash
npx -y add-skill <owner/repo> --skill <skill-name> --global -a opencode -a claude-code -y
```

- List skills in a repo: `npx -y add-skill <owner/repo> --list`

### 4) Load and apply

```
skill({ name: "<skill-name>" })
```

**If loading fails** (session caching):

1. Read from disk: `~/.claude/skills/<skill-name>/SKILL.md`
2. Or spawn subagent to load it fresh
3. Last resort: tell user to restart session

### 5) Follow the skill

Apply the loaded skill's instructions to the current task.

## Notes

- Skip install if already installed
- Surface errors with the exact command if install fails
