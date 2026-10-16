import { projectPeerGuidance } from "./lib/projects/peer-guidance";

export const projectGuidance = (backlog: string) => `---
name: worker-projects
description: Use when your session wears a project ref: to find the other sessions on your project, tell one what changes its ticket, or leave a note on a ticket nobody works on.
---

${projectPeerGuidance(backlog)}
`;
