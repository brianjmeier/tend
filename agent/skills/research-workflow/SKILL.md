---
name: research-workflow
description: Problem resolution using documentation and web search. Use when encountering errors, unknown APIs, or needing to learn about frameworks and libraries.
license: MIT
compatibility: opencode, claude-code, codex
---

# Research Workflow

When you encounter an error or unknown situation, follow this strategy:

## 1. Use Context7 First

For framework/library documentation:
```
1. context7_resolve-library-id("express")  → get library ID
2. context7_get-library-docs(id, topic)    → get specific docs
```

Best for:
- Framework-specific APIs
- Library usage patterns
- Configuration options
- Best practices for specific tools

## 2. Use Web Search

For runtime errors, version issues, or general problems:
```
websearch_openai_web_search("error message or question")
```

Best for:
- Error messages and stack traces
- Version compatibility issues
- General programming questions
- Recent updates or changes

## 3. Analyze and Retry

After gathering information:
1. Apply what you learned
2. Try the solution
3. If it fails, search for alternative approaches
4. Document what worked

## 4. Document Findings

Log significant findings for future reference:
- What the problem was
- What you searched for
- What solution worked
- Why it works

## When to Use Each Tool

| Situation | Tool |
|-----------|------|
| "How do I use X in React?" | Context7 |
| "TypeError: Cannot read property..." | Web Search |
| "Best practices for authentication" | Context7 then Web Search |
| "Package X not compatible with Y" | Web Search |
| "How to configure Vite for..." | Context7 |

## Problem Resolution Flow

```
Error occurs
    ↓
Is it framework/library specific?
    Yes → Context7 first
    No  → Web Search first
    ↓
Apply solution
    ↓
Still failing?
    Yes → Try other source
    No  → Document and continue
```

## Tips

- Be specific in searches - include version numbers and exact error text
- Check if documentation is for the correct version
- Look for official docs before Stack Overflow
- When multiple solutions exist, prefer the one matching your codebase patterns
