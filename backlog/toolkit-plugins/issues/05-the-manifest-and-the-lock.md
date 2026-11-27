ID: PLUG-05
Status: ready-for-agent
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: PLUG-02, and the first install being tested, and Brian's word (FD-R38)
Spec: [Sharing toolkits as plugins](../plan.md)

# A plugin has a manifest, and your folder a lock file

**Why**: PL-1. Brian ruled a plugin is carried by "A git address at a revision" and lands "In your one named folder" (FD-R35).

**What**: `plugin.json` in a source (name, version, SDK interface number, the ids it holds); `plugins.lock` in the person's folder (source, revision, hash of what was placed). The Reviewers toolkit copied by hand on 27 November gets its lock line.

**How it is proved**: Both files decode with required fields and unions; a malformed one is refused in words.

**Ref**: `backlog/toolkit-plugins/plan.md`.

## Comments
