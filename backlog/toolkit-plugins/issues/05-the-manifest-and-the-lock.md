ID: PLUG-05
Status: in-review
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

2026-11-28: built on `brian/night-plug`. `packages/protocol/src/plugins.ts` decodes `plugin.json` (name, version, writtenFor, toolkits, roles) and `plugins.lock` (plugins: name, version, source git{address, revision, folder} or folder{path}, toolkits, roles, files, sha256), each in one place, refused in words when malformed. The Reviewers copy in the person's folder was not touched; its line is in `night-plug-REPORT.md`. How the sha256 is computed is left to PLUG-04.
