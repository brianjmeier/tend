ID: SAFE-12
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-12-02
Project: safety-databases
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# A brought client's secret is withheld in every encoding, and two first sends record one host

**Why**

Left by the second read of the lane for an MCP server's own client
(AFTER-197), 2 Dec. Neither is reachable by a Tendy alone; both need a
server that misbehaves.

**What**

- A token endpoint's answer that echoes the secret is shown with the
  secret withheld also when it comes back as a base64 Basic header, with
  JSON escapes, or with `+` for a space.
- Two first sign-ins of one server at the same moment cannot send the
  secret to two hosts: the host is recorded once, and the second send
  reads that record.

**How**

In the proxy: the withholding compares the encodings the secret can
leave in, and the first send takes the record under the proxy's own
lock before any request leaves.

**How it is proved**

A stand-in server that echoes each encoding, and two sign-ins started
together against a server whose token endpoint moves between them: one
host is recorded and nothing reaches the other.
