// The Caras export skill every program carries on this setup, beside Tend's
// own tend and tend-pages skills. Caras is the MCP server each machine's agent
// policy declares (`agent-policy.json` `mcpServers.caras`).

export const carasExportSkill = `---
name: caras-export
description: Export a Tend board, whole or in part, to Caras as artifacts. Read when the person asks to send, share, publish or export a board, its pages or a selection to Caras.
---

# Export a board to Caras

Caras (\`https://mcp.caras.app/mcp\`) keeps artifacts that people read, share
and comment on. Every program Tend launches here has it as the MCP server
\`caras\`; its sign-in grants \`artifacts:read\`, \`artifacts:write\`,
\`artifacts:share\` and \`artifacts:comments\`.

## 1. Check Caras answers

Look for the \`caras\` tools (\`mcp__caras__…\`; search "caras" where tools wait
behind tool search). None, or a sign-in error: stop and tell the person that
Caras needs signing in on this program, then go on with other work. Never ask
for a token; the program signs in itself.

## 2. Read what to export

- Whole board: board.read with \`board\`.
- The person's selection: the \`selection\` that board.read answers, or the
  [tend board] block's selection. Export only those shapes and the pages they
  name.
- Some pages: the shape ids the person named, or the items an index page
  links to.

Keep each html shape's \`id\`, \`html\`, \`w\`, and the shapes anchored into it
(\`anchor.page\` is its id). Native shapes outside any page (rects, text,
arrows) have no html: read them once more with \`as: "image"\` and export that
PNG, or redraw a small set as SVG in one artifact.

## 3. Map pages to Caras artifacts (try next)

Nobody had signed in when this skill was written, so Caras's tool names and
inputs are unknown. Try next, on the first export:

1. List the \`caras\` tools and read each one's description and input schema.
2. Pick the tool that creates an HTML (or Markdown) artifact, and the one
   that updates it. One page is one artifact; an index page is one too.
3. Tell the person which tools and fields you used, so this skill can name them.

Until then, make one artifact per page, titled from the page's \`<h1>\`, with
the page html as its body. Name each page's artifact in your reply, so a
re-export updates it rather than adding a second one.

## What a page loses in Caras

Say this to the person with every export, naming the pages it touched:

- Tend's page kit: \`tend-pair\`, \`tend-chip\`, \`tend-callout\`, \`tend-table\`,
  \`tend-grid\` and \`tend-meta\` are styled by Tend's stylesheet. Inline the CSS
  they need or the page reads unstyled.
- Diagrams in a \`figure.tend-board\` region: their shapes live on the board,
  not in the html. Export the board's PNG for them or the figure is empty.
- Board links: \`data-board-link\`, \`data-board-session\` and shape links point
  into Tend and go dead. Turn a link to another exported page into a link to
  its artifact, and drop the rest.
- Board comments and their replies stay on the board.
- The person's theme colours: Caras shows its own.
- Mermaid blocks render only if Caras renders \`pre.mermaid\`.
`
