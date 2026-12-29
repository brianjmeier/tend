import { cp, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import type { Skill } from "../../../packages/protocol/src/index";
import { roleHeld } from "../../../packages/tend/src/holding";
import { skillDescription } from "../../../packages/tend/src/role";
import { qrCodeOf, qrPathOf, qrSideOf } from "../../../packages/view/src/qr";
import { WORDS } from "../../../toolkits/garden/words";
import { shipped } from "../../../tooling/guidance";
import { releases } from "../releases/notes";
import { releaseAssets, releasePages } from "../releases/pages";

type Registry = Awaited<ReturnType<typeof shipped>>;

const site = join(import.meta.dir, "..");
const escape = (text: string) => Bun.escapeHTML(text);
const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
export const PHONE = "https://tend.brianmeier.dev/phone/";

const scanOf = (text: string, label: string) => {
  const qr = qrCodeOf(text);
  if (qr === null) throw new Error(`${text} is too long for a code`);
  const side = qrSideOf(qr);
  return `<svg class="scan" role="img" aria-label="${escape(label)}" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><rect width="${side}" height="${side}" fill="#fff"/><path d="${qrPathOf(qr)}" fill="#132b22"/></svg>`;
};

const marked = (text: string) =>
  escape(text).replace(/`([^`]+)`/g, "<code>$1</code>");

const skillsOf = (
  kind: "roles" | "toolkits",
  owner: string,
  skills: readonly Skill[],
) =>
  skills.map((skill) => ({
    skill,
    owner,
    path: `skills/${kind}/${owner}/${skill.name}/SKILL.md`,
  }));

export const reference = async (registry: Registry) => {
  const files = releasePages(releases);
  const roles = registry.roles();
  const kits = registry.toolkits();
  const sources = [
    ...roles.flatMap(({ id }) =>
      skillsOf("roles", id, registry.role(id)!.skills),
    ),
    ...kits.flatMap((kit) => skillsOf("toolkits", kit.id, kit.skills)),
  ];
  const paths = new Map(sources.map(({ skill, path }) => [skill, path]));
  const held = roles.map((role) => ({
    ...role,
    workspace: registry.role(role.id)!.worksIn.kind,
    skills: roleHeld(registry, role.id).skills.map((skill) => {
      const path = paths.get(skill);
      if (!path) throw new Error(`Missing skill ${role.id}/${skill.name}`);
      return path;
    }),
  }));
  const skills = sources.map(({ skill, path, owner }) => {
    files.set(path, skill.body);
    return {
      path,
      owner,
      name: skill.name,
      description: skillDescription(skill),
      roles: held
        .filter((role) => role.skills.includes(path))
        .map((role) => role.id),
    };
  });
  const library = {
    roles: Object.fromEntries(held.map((role) => [role.id, role.skills])),
    skills,
    words: WORDS,
    toolkits: kits.map((kit) => kit.id),
  };
  files.set("library.json", JSON.stringify(library, null, 2) + "\n");
  files.set(
    "llms.txt",
    [
      "# Tend",
      "",
      "> Skills and glossary shipped with Tend. A garden can add its own toolkits.",
      "",
      "- [Role assignments, skill paths and garden.about definitions](library.json)",
      "- [Every docs page in reading order](docs/ai.html#pages)",
      ...skills.map(
        (s) => `- [${s.owner} / ${s.name}](${s.path}) — ${s.description}`,
      ),
      "",
    ].join("\n"),
  );

  const render = async (page: string, slot: string, html: string) => {
    const marker = `<template data-insert="${slot}"></template>`;
    const source = await Bun.file(join(site, page)).text();
    if (!source.includes(marker))
      throw new Error(`Missing ${marker} in ${page}`);
    files.set(
      page,
      source.replace(marker, () => html),
    );
  };
  const cards = skills.map((s) => {
    const label = `${s.owner} / ${s.name}`;
    const title = s.name === "role" ? `${s.owner} role` : s.name;
    const words = title.replaceAll("-", " ");
    const heading = (words.charAt(0).toUpperCase() + words.slice(1))
      .replace(/^Mcp /, "MCP ")
      .replace(/\bcloudflare\b/, "Cloudflare")
      .replace(/\btendy\b/, "Tendy");
    const uses = s.roles.length
      ? `Used by ${s.roles.join(", ")}`
      : `Available with the ${s.owner} toolkit`;
    return `<article class="skill" id="${s.path.split("/").slice(1, -1).join("-")}">
      <details>
        <summary><svg class="g" aria-hidden="true"><use href="#g-right"/></svg>${escape(heading)}</summary>
        <p>${marked(s.description)}</p>
        <div class="skill-info">
          <span>${escape(uses)}</span>
          <a href="../${s.path}" aria-label="SKILL.md for ${escape(label)}">SKILL.md</a>
        </div>
        <pre>${escape(files.get(s.path)!)}</pre>
      </details>
      <button type="button" data-skill="../${s.path}" aria-label="Copy skill for ${escape(label)}" hidden><svg class="g" aria-hidden="true"><use href="#g-copy"/></svg><span aria-live="polite">Copy</span></button>
    </article>`;
  });
  await render(
    "index.html",
    "phone",
    scanOf(PHONE, "A code to scan with your phone to get the Tend phone app"),
  );
  await render("docs/ai.html", "skills", cards.join("\n"));
  await render(
    "docs/words.html",
    "words",
    WORDS.map(
      ({ word, says }) =>
        `<dt id="${slug(word)}">${escape(word)}</dt><dd>${marked(says)}</dd>`,
    ).join("\n"),
  );
  await render(
    "docs/toolkits.html",
    "toolkits",
    library.toolkits.map((id) => `<code>${escape(id)}</code>`).join(", "),
  );
  await render(
    "docs/roles.html",
    "roles",
    held
      .map((role) => {
        const links = role.skills.map(
          (path) =>
            `<a href="../${path}">${escape(path.split("/").at(-2)!)}</a>`,
        );
        const workspaces = {
          reading: "Read-only checkout",
          worktree: "Own worktree",
          folder: "Folder",
        };
        return `<tr><td>${escape(role.name)}</td><td>${links.join(", ")}</td><td>${workspaces[role.workspace]}</td></tr>`;
      })
      .join("\n"),
  );
  return files;
};

export const COPIED = [
  "index.html",
  "landed.js",
  "site.css",
  "site.js",
  "fonts",
  "tendy",
  "scenes",
  "phone",
  "demos",
  "releases/releases.css",
  ...releaseAssets(releases),
];

if (import.meta.main) {
  const out = join(site, "dist");
  const files = await reference(await shipped());
  await rm(out, { recursive: true, force: true });
  for (const path of COPIED) {
    await cp(join(site, path), join(out, path), { recursive: true });
  }
  for (const page of await readdir(import.meta.dir)) {
    if (/\.(html|css|js)$/.test(page) && !files.has("docs/" + page))
      await cp(join(import.meta.dir, page), join(out, "docs", page));
  }
  for (const [path, content] of files)
    await Bun.write(join(out, path), content);
}
