ID: SC-13
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: saved-code
Spec: [Saved code](../README.md)
Blocked by: SC-11

# A saved program outlives its Tendy only as a tool in the person's folder, on his press

**Why**: Saved code is disposable until the person keeps it (SC-05, ruled 25 Oct: "sprout or Tendy proposes, Brian locks"). In the station era it was locked into a kit. In Gardens what lasts is the person's folder of toolkits and roles, written by `toolkits/saving`.

**What**: A Tendy proposes one of its saved programs as a tool of a toolkit in the person's folder. The ask shows the exact source and its hash. On his press Tend writes those bytes as the tool, and refuses if the source changed since the ask was raised. The toolkit then loads like any of his, and the Tendy's own copy stays disposable.

**How**: An ordinary ask; only the person's press lands it. `saving` writes the file.

**How it is proved**: Through the fake garden: the press writes the exact bytes and the toolkit loads; a source changed after the ask is refused in words; no press, nothing written.
