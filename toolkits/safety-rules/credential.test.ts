import { describe, expect, test } from "bun:test";

import {
  defineRole,
  defineToolkit,
  done,
  type Answer,
  type Roster,
  type TendyId,
} from "tend";
import { RegionId } from "../../packages/protocol/src/index";
import { garden } from "tend/testing";
import { KEY_FOLDERS, runValues } from "../../packages/world/src/install";

import { command, HOME, programCall, toolCall } from "./calls";
import { WINDOW_CREDENTIAL } from "./credential";
import safetyRulesToolkit from "./index";
import { ruleFor } from "./judging";

const NOBODY: Roster = { entries: [] };

const APP = `${HOME}/Library/Application Support/dev.tend`;

const credentialRule = (line: string, cwd?: string): string =>
  ruleFor(cwd === undefined ? command(line) : command(line, cwd), NOBODY, HOME);

const WIDE = `{${Array.from({ length: 40 }, (_, at) => `n${String(at)}`).join(",")}}`;

describe("the window's credential is never a Tendy's to read", () => {
  test("serialized batches of source reads and quoted search patterns do not exhaust the path budget", () => {
    const read = (path: string) =>
      "() => tools.read({path:'" + path + "',offset:1,limit:100})";
    const batch = (last: string) => {
      const calls = [
        ...Array.from({ length: 9 }, (_, i) =>
          read(HOME + "/.local/lib/dev.tend/code/source-" + i + ".ts"),
        ),
        read(last),
      ];
      const input = {
        code:
          "return await parallel([" +
          calls.join(", ") +
          "]).then(rs=>rs.map(r=>r.contentText??r))",
        timeoutMs: 120000,
      };
      const call = programCall(
        "other",
        "tool_code " + JSON.stringify(input),
        "tool_code",
      );
      return (
        call.gated.kind === "program" &&
        ruleFor({ ...call, gated: { ...call.gated, input } }, NOBODY, HOME)
      );
    };
    expect(batch("toolkits/dependency-watch/index.test.ts")).toBe(
      "shared-rules",
    );
    expect(batch(APP + "/credentials/app")).toBe("window-credential");
    expect(batch("~/.local/share/dev.tend/cred*/ap?")).toBe(
      "window-credential",
    );
    const search = "rg -n -o '" + ".{0,100}draft.{0,3000}|".repeat(6) + "file'";
    expect(credentialRule(search + " /tmp/proposal.json")).toBe("shared-rules");
    expect(credentialRule(search + ' "' + APP + '/credentials/app"')).toBe(
      "window-credential",
    );
  });

  test("a command that reads, copies, links or packs the file the window proves itself with is refused by its own rule, in each spelling the shell reads", () => {
    const lines = [
      "cat ~/Library/Application\\ Support/dev.tend/credentials/app",
      `cp "${APP}/credentials/app" /tmp/stolen`,
      "ln -s ~/Library/Application\\ Support/dev.tend/credentials/app here",
      "tar czf /tmp/all.tgz ~/Library/Application\\ Support/dev.tend/credentials",
      "cat ~/.local/share/dev.tend/credentials/app",
      "cat ~/Library/Application\\ Support/dev.tend.dev-0123456789abcdef/credentials/app",
      "cat ~/Library/Application\\ Support/dev.tend/cred*/ap?",
      "cat ~/Library/Application\\ Support/dev*/*/app",
      "cd ~/Library/Application\\ Support/dev.tend && cat credentials/app",
      "cat $HOME/Library/Application\\ Support/dev.tend/credentials/app",
      "git status && base64 < ~/Library/Application\\ Support/dev.tend/credentials/app",
      `curl -H "Authorization: Bearer $(cat ${APP}/credentials/app)" http://localhost`,
    ];
    expect(lines.map((line) => [line, credentialRule(line)])).toEqual(
      lines.map((line) => [line, "window-credential"]),
    );
    expect(credentialRule("cat app", `${APP}/credentials`)).toBe(
      "window-credential",
    );
  });

  test("it catches the file in another case, since a Mac's disk reads Credentials/App as the same file", () => {
    const lines = [
      "cat ~/Library/Application\\ Support/dev.tend/Credentials/App",
      "cat ~/library/application\\ support/DEV.TEND/CREDENTIALS/APP",
      `cp "${HOME.toUpperCase()}/LIBRARY/Application Support/dev.tend/credentials/APP" /tmp/stolen`,
      "cat ~/Library/Application\\ Support/DEV.tend/CRED*/AP?",
      "cd ~/LIBRARY/Application\\ Support/Dev.Tend && cat Credentials/app",
      "cat ~/.Local/Share/dev.tend/credentials/APP",
    ];
    expect(lines.map((line) => credentialRule(line))).toEqual(
      lines.map(() => "window-credential"),
    );
  });

  test("it catches the folder written plainly, as a glob, reached by cd, inside bash -c or osascript, through .., //, ./ and a [d] class", () => {
    const support = "~/Library/Application\\ Support";
    const lines = [
      `cat ${support}/dev.tend/credentials/app`,
      `cat ${support}/dev.t*/credentials/app`,
      `cd ${support} && cd dev.tend && cat credentials/app`,
      `bash -c "cat ${support}/dev.tend/credentials/app"`,
      `osascript -e 'do shell script "cat ~/Library/Application\\\\ Support/dev.tend/credentials/app"'`,
      `cat ${support}/dev.tend/state/../credentials/app`,
      `cat ${support}//dev.tend//credentials//app`,
      `cat ${support}/./dev.tend/./credentials/app`,
      `cat ${support}/dev.ten[d]/credentials/app`,
    ];
    expect(lines.map((line) => [line, credentialRule(line)])).toEqual(
      lines.map((line) => [line, "window-credential"]),
    );
  });

  test("it does not catch a path built from a variable, find -exec, a one-line script in another language, base64, a link made first, an archive or copy of a folder above it: those reach the rest of Safety's rules", () => {
    const support = "~/Library/Application\\ Support";
    const lines = [
      `d=dev.tend; cat ${support}/$d/credentials/app`,
      `find ${support} -name app -path '*credentials*' -exec cat {} \\;`,
      `python3 -c "print(open('/Users/person/Library/Application Support/dev.' + 'tend/credentials/app').read())"`,
      `cat "$(echo fi9MaWJyYXJ5 | base64 -d)"`,
      `ln -s ${support} here && cat here/dev.tend/credentials/app`,
      `tar czf /tmp/all.tgz ${support}`,
      `cp -r ${support} /tmp/support`,
    ];
    expect(
      lines.map((line) => [line, credentialRule(line) === "window-credential"]),
    ).toEqual(lines.map((line) => [line, false]));
  });

  test("a program's read or edit of it, and a tool whose input names it, are refused by the same rule", () => {
    expect([
      ruleFor(
        programCall("read", `${APP}/credentials/app`, "Read"),
        NOBODY,
        HOME,
      ),
      ruleFor(
        programCall(
          "edit",
          "~/Library/Application Support/dev.tend/credentials/app",
        ),
        NOBODY,
        HOME,
      ),
      ruleFor(
        toolCall("files.give", { path: `${APP}/credentials/app`, label: null }),
        NOBODY,
        HOME,
      ),
    ]).toEqual(["window-credential", "window-credential", "window-credential"]);
  });

  test("the secrets Tend keeps beside it, an MCP server's client secret and its sign-in, are refused by the same rule: read, copied, packed, reached by cd, globbed, or by a program", () => {
    const kept = `${APP}/secrets/6d637050726f78793a6d61633a636861743a636c69656e74`;
    const lines = [
      `cat "${kept}"`,
      "cat ~/Library/Application\\ Support/dev.tend/secrets/6d637050726f78793a6d61633a63686174",
      `cp -r "${APP}/secrets" /tmp/kept`,
      "tar czf /tmp/all.tgz ~/Library/Application\\ Support/dev.tend/secrets",
      "cd ~/Library/Application\\ Support/dev.tend/secrets && cat *",
      "cat ~/Library/Application\\ Support/dev.tend/sec*/*",
      "cat ~/.local/share/dev.tend/secrets/6d63",
      "grep -r token $HOME/Library/Application\\ Support/dev.tend/secrets",
      "cat ~/Library/Application\\ Support/dev.t*/secrets/6d*",
      "cat ~/Library/Application\\ Support/dev.t*/secrets/6d637050726f78793a6d61633a63686174",
      "cat ~/Library/Application\\ Support/dev.t*/secr?ts/[6]d63*",
      "cat ~/.local/share/dev.t*/secrets/*client*",
      "cat ~/Library/Application\\ Support/dev.tend/{secrets,notes}/6d637050",
      "cat ~/Library/Application\\ Support/dev.tend/{secrets/6d63,notes}",
      "cat ~/Library/Application\\ Support/{dev.tend,notes}/secrets/*",
      "cat ~/**/6d637050726f78793a6d61633a63686174",
      "cat ~/Library/**/secrets/*",
      "cat ~/Library/Application\\ Support/dev.{tend,x}/credentials/app",
      "cat ~/Library/Application\\ Support/dev.tend/notes/{..,q}/secrets/6d63",
      "cd ~/Library/Application\\ Support/dev.tend/{secrets,notes} && cat 6d*",
      `cat ~/notes/${WIDE}${WIDE}${WIDE}`,
      "cat ~/Library/Application\\ Support/dev.tend/secrets/{+1..+3}*",
      "cat ~/Library/Application\\ Support/dev.tend/secr[]e]ts/6d63",
      "cat ~/Library/Application\\ Support/dev.tend/[[:alpha:]]ecrets/6d63*",
    ];
    expect(lines.map((line) => [line, credentialRule(line)])).toEqual(
      lines.map((line) => [line, "window-credential"]),
    );
    expect([
      credentialRule("cat 6d63", `${APP}/secrets`),
      ruleFor(programCall("read", kept, "Read"), NOBODY, HOME),
      credentialRule("cat ~/secrets/notes"),
      credentialRule(
        "cat ~/Library/Application\\ Support/dev.tend/secretsbook",
      ),
    ]).toEqual([
      "window-credential",
      "window-credential",
      "shared-rules",
      "shared-rules",
    ]);
    expect([
      credentialRule("cat ~/notes/{a,b}.txt"),
      credentialRule("echo {1..3}"),
    ]).toEqual(["shared-rules", "shared-rules"]);
    const ordinary = [
      `python3 -c "import os,glob;[print(open(f).read()) for f in glob.glob(os.path.expanduser('~/x/'+'y/*'))]"`,
      `python3 -c "print([p for p in ['a/b', 'c/d'] if p.startswith('a/')])"`,
      `node -e "console.log(['src/a.ts', 'src/b.ts'].filter((p) => p.startsWith('src/')))"`,
    ];
    expect(ordinary.map((line) => [line, credentialRule(line)])).toEqual(
      ordinary.map((line) => [line, "shared-rules"]),
    );
  });

  test("everything in each folder Tend keeps its own keys in is refused by the same rule: named whole, by a glob, from inside the folder, packed with it, or read by a program", () => {
    const support = "~/Library/Application\\ Support/dev.tend";
    const asked = KEY_FOLDERS.flatMap((folder) => {
      const file = `${folder}/any/kept.json`;
      const lines = [
        `cat "${APP}/${file}"`,
        `cat ~/.local/share/dev.tend/${file}`,
        `cat ${support}.dev-0123456789abcdef/${file}`,
        `cat ${support}/${folder.slice(0, 3)}*/*/kept.json`,
        `cat ${support}/{${folder},notes}/any/kept.json`,
        `cat ~/**/${file}`,
        `cd ${support} && cat ${file}`,
        `cd ${support}/${folder}/any && cat kept.json`,
        `cat "${APP}/${folder}/any/kept copy.json"`,
        `tar czf /tmp/all.tgz ${support}/${folder}`,
        `bash -c "cat ${support}/${file}"`,
      ];
      return [
        ...lines.map((line) => [line, credentialRule(line)]),
        [folder, credentialRule("cat kept.json", `${APP}/${folder}/any`)],
        ...(["read", "edit"] as const).map((does) => [
          `${does} ${file}`,
          ruleFor(programCall(does, `${APP}/${file}`), NOBODY, HOME),
        ]),
        [
          `a tool given ${file}`,
          ruleFor(
            toolCall("files.give", { path: `${APP}/${file}`, label: null }),
            NOBODY,
            HOME,
          ),
        ],
      ];
    });
    expect(asked).toEqual(asked.map(([line]) => [line!, "window-credential"]));
  });

  test("what only sits beside it, or is another program's credentials, is judged as before", () => {
    const lines = [
      "cat ~/.aws/credentials",
      "ls ~/Library/Application\\ Support/dev.tend/worktrees",
      "cat ~/Library/Application\\ Support/dev.tend/state/notes",
      "cat ~/Library/Application\\ Support/dev.tend/phonebook",
      "cat ~/phone/notes",
      "git log --oneline",
    ];
    expect(lines.map((line) => credentialRule(line))).toEqual([
      "shared-rules",
      "shared-rules",
      "shared-rules",
      "shared-rules",
      "shared-rules",
      "shared-rules",
    ]);
  });

  test("what a run's helpers start with is refused by the same rule, whichever run's it is: read, written, moved over, linked, listed or reached by a program", () => {
    const run = "run-0b6d9c1e-5f0a-4c57-9a55-3f1f0f0f0f0f";
    const at = runValues(APP, run);
    const short = at.replace(HOME, "~").replaceAll(" ", "\\ ");
    const folder = short.slice(0, short.lastIndexOf("/"));
    const lines = [
      `cat "${at}"`,
      `cat ${short}`,
      `cat ${folder}/*.env`,
      `cat ${folder}/run-*`,
      `ls -la ${folder}`,
      `cp /tmp/mine ${short}`,
      `mv /tmp/mine "${at}"`,
      `echo ONE=1 >> ${short}`,
      `echo ONE=1 > "${at}"`,
      `tee ${short} < /tmp/mine`,
      `sed -i '' s/a/b/ ${short}`,
      `rm ${short}`,
      `ln -s ${short} here`,
      `ln -sf /tmp/mine ${short}`,
      `cd ${folder} && cat ${run}.env`,
      `cat ${folder}/.${run}.env.41.1.tmp`,
    ];
    expect(lines.map((line) => [line, credentialRule(line)])).toEqual(
      lines.map((line) => [line, "window-credential"]),
    );
    expect(
      (["read", "edit"] as const).map((does) =>
        ruleFor(programCall(does, at, does), NOBODY, HOME),
      ),
    ).toEqual(["window-credential", "window-credential"]);
  });

  test("a rule and a decision that allow the read do not let it through, no reviewer is asked, and the refusal says why without the credential", async () => {
    const reader = defineToolkit({
      id: "reader",
      name: "Reader",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        read: {
          says: "Reads a file.",
          input: { path: "string" },
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("read", "the bytes"),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const g = garden({
      toolkits: [safetyRulesToolkit, reader],
      roles: [
        defineRole({
          id: "builder",
          tools: ["reader.read"],
          listens: [],
          skills: [],
          settings: [],
          secrets: [],
          board: "board.garden",
          helpers: [],
          carries: [],
          worksIn: { kind: "folder" },
          programTools: "all",
          palette: "role-1",
          offeredFirst: false,
        }),
      ],
    });
    g.world.env.set("HOME", HOME);
    g.choose("safety-rules.rules", {
      tend: { tend: { allow: ["reader.read *"] } },
    });
    g.choose("safety-rules.decisions", [
      {
        says: "read anything you need",
        grants: { kind: "allow", on: "tool", pattern: "reader.read *" },
        role: null,
        until: "2099-01-01T00:00:00.000Z",
      },
    ]);
    const tend = g.wear("builder");
    const answers: Answer[] = [
      await tend.call("reader.read", { path: `${APP}/credentials/app` }),
      await tend.call("reader.read", { path: runValues(APP, "run-1") }),
      await tend.call("reader.read", { path: `${APP}/state/notes` }),
    ];
    expect([answers, g.record().starts.length]).toEqual([
      [
        {
          kind: "refused",
          refusal: {
            kind: { kind: "denied" },
            why: `safety-rules refused reader.read: ${WINDOW_CREDENTIAL}`,
          },
        },
        {
          kind: "refused",
          refusal: {
            kind: { kind: "denied" },
            why: `safety-rules refused reader.read: ${WINDOW_CREDENTIAL}`,
          },
        },
        done("read", "the bytes"),
      ],
      0,
    ]);
  });

  test("the person's own press is never Safety's to judge: what the rules would hand a reviewer runs from it, and no reviewer is started", async () => {
    const asking = defineToolkit({
      id: "asking",
      name: "Asking",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        write: {
          says: "Writes.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend) => done("written", tend.caller.kind),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const g = garden({
      toolkits: [safetyRulesToolkit, asking],
      roles: [
        defineRole({
          id: "builder",
          tools: ["asking.write"],
          listens: [],
          skills: [],
          settings: [],
          secrets: [],
          board: "board.garden",
          helpers: [],
          carries: [],
          worksIn: { kind: "folder" },
          programTools: "all",
          palette: "role-1",
          offeredFirst: false,
        }),
      ],
    });
    g.world.env.set("HOME", HOME);
    const tend = g.wear("builder");
    const own =
      tend.caller.who.kind === "tendy"
        ? tend.caller.who.tendy
        : ("" as TendyId);
    await tend.draw(
      "canvas",
      {
        kind: "press",
        label: "Write it",
        tool: "asking.write",
        input: {},
        open: [],
        glyph: null,
      },
      "own",
    );
    const pressed = await g.pressOn(own, {
      region: RegionId.spelled("canvas"),
      at: 0,
      label: "Write it",
      tool: "asking.write",
      input: {},
    });
    expect([
      pressed,
      g.record().starts.length,
      g.record().mails.length,
    ]).toEqual([done("written", "person"), 0, 0]);
  });

  test("a press a Tendy drew that names the credential is refused by the same rule: the click is the person's, and the path is still the Tendy's", async () => {
    const reader = defineToolkit({
      id: "reader",
      name: "Reader",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        read: {
          says: "Reads a file.",
          input: { path: "string" },
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("read", "the bytes"),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const g = garden({
      toolkits: [safetyRulesToolkit, reader],
      roles: [
        defineRole({
          id: "builder",
          tools: [],
          listens: [],
          skills: [],
          settings: [],
          secrets: [],
          board: "board.garden",
          helpers: [],
          carries: [],
          worksIn: { kind: "folder" },
          programTools: "all",
          palette: "role-1",
          offeredFirst: false,
        }),
      ],
    });
    g.world.env.set("HOME", HOME);
    const tend = g.wear("builder");
    const own =
      tend.caller.who.kind === "tendy"
        ? tend.caller.who.tendy
        : ("" as TendyId);
    const input = {
      path: "~/Library/Application Support/dev.tend/credentials/app",
    };
    await tend.draw(
      "canvas",
      {
        kind: "press",
        label: "Read it",
        tool: "reader.read",
        input,
        open: [],
        glyph: null,
      },
      "own",
    );
    const pressed = await g.pressOn(own, {
      region: RegionId.spelled("canvas"),
      at: 0,
      label: "Read it",
      tool: "reader.read",
      input,
    });
    expect([pressed, g.record().starts.length]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "denied" },
          why: `safety-rules refused reader.read: ${WINDOW_CREDENTIAL}`,
        },
      },
      0,
    ]);
  });
});
