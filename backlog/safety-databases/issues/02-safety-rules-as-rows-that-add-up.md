ID: SAFE-02
Status: ready-for-agent
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# Safety rules are rows that add up

**Why**: The rules are raw JSON in Settings. Asked what a garden's own rules should mean, Brian ruled "Rows that add up" (FD-R36).

**What**: The rules are kept as rows of kind, tier and pattern, shown by the list Settings already has. Home's rules always apply and a garden's rows add to them. The old object is still read at the one place rules are decoded; a value saved from then on is written as rows.

**How it is proved**: The same calls are judged the same against an old object and against its rows; a garden with rows adds to Home's and no longer replaces them; the report says which tier wins when both match.

**Ref**: `toolkits/safety-rules/rules.ts` (`decodeRules`, `stricter`), `apps/daemon/src/settings/index.ts` (`itemsOf`).

## Comments
