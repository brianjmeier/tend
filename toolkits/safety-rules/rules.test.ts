import { expect, test } from "bun:test";

import type { Json } from "tend";

import {
  command,
  commands,
  CWD,
  HOME,
  programCall,
  rulesOf,
  toolCall,
} from "./calls";
import {
  classify,
  decodeRules,
  ruleOn,
  GIT_FILES,
  narrowing,
  UNMATCHED,
  UNREAD,
  UNVOUCHED,
  type Classified,
  type Rules,
} from "./rules";

const said = (tier: Classified["tier"], reason: string): Classified => ({
  tier,
  reason,
});

const tierOf = (rules: Rules, line: string): Classified["tier"] =>
  classify(command(line), rules, null, HOME).tier;

const tools = (allow: readonly string[]): Rules =>
  rulesOf({ tend: { tend: { allow: [...allow] } } });

const own = (file: Parameters<typeof narrowing>[0]): Rules => {
  const narrow = narrowing(file);
  if (narrow === null) throw new Error("it narrows nothing");
  return narrow;
};

const standard = (): Rules =>
  commands(
    ["hg *", "cd *", "ls*"],
    ["hg push --force*", "rm -rf *"],
    ["hg push*"],
    [],
  );

const quoting = (): Rules =>
  commands(["grep*", "echo*", "cat*"], ["rm -rf*"], [], []);

test("the shared file reads Pi's bash lists and the tend key, ignoring Pi's reviewer settings", () => {
  const rules = rulesOf({
    reviewer: { agent: "permission-reviewer", models: ["x"] },
    bash: {
      allow: ["hg *"],
      deny: ["hg push --force*"],
      pushAllowBranches: ["main"],
    },
    tend: {
      edit: { allow: ["{cwd}/*"], deny: ["*/.env*"] },
      tend: { allow: ["board.*"], check: ["actions.*"] },
    },
  });
  expect(rules.commands).toEqual({
    allow: ["hg *"],
    deny: ["hg push --force*"],
    check: [],
    denyAbsolute: [],
  });
  expect(rules.tools).toEqual({
    allow: ["board.*"],
    deny: [],
    check: ["actions.*"],
    denyAbsolute: [],
  });
});

test("rules that cannot be read whole are refused, naming where", () => {
  expect(decodeRules({ bash: { allow: "hg *" } })).toBe(
    "bash.allow must be a list of patterns",
  );
  expect(decodeRules({ bash: { allow: [" "] } })).toBe(
    "bash.allow must be a list of patterns",
  );
  expect(decodeRules({ tend: { files: { allow: [] } } })).toBe(
    'tend names no kind "files"',
  );
  expect(decodeRules({ tend: { edit: { maybe: [] } } })).toBe(
    'tend.edit takes allow, deny, check and denyAbsolute, not "maybe"',
  );
  expect(decodeRules("hg *")).toBe("The rules must be a list of rules.");
});

test("a command naming a rules file goes to the reviewer even where a broader allow matches", () => {
  const guarded = commands(
    ["cp*", "cat *", "python*", "tee *"],
    [],
    ["*permissions.json*"],
    [],
  );
  for (const line of [
    "cp /tmp/x ~/.pi/agent/permissions.json",
    "cat .pi/permissions.json",
    'python -c \'open("permissions.json","w")\'',
    "tee /work/tend/.pi/permissions.json",
  ]) {
    expect(classify(command(line), guarded, null, HOME)).toEqual(
      said("check", "Matched *permissions.json*"),
    );
  }
  expect(tierOf(guarded, "cp /tmp/x /tmp/y")).toBe("allow");
});

test("a project's own rules send a call to the reviewer under their own name when the shared file has nothing to say", () => {
  const shared = commands(["hg *"], [], [], []);
  const narrow = own({ bash: { check: ["make *"] } });
  expect(classify(command("make deploy"), shared, narrow, HOME)).toEqual(
    said("check", "Matched make *"),
  );
  expect(classify(command("ls"), shared, narrow, HOME)).toEqual(
    said("check", UNMATCHED),
  );
});

test("a project's own rules never allow, even when handed an allow list", () => {
  const shared = commands(["hg *"], [], ["hg push*"], []);
  const narrow = own({ bash: { allow: ["*"] } });
  expect(classify(command("curl https://x"), shared, narrow, HOME)).toEqual(
    said("check", UNMATCHED),
  );
  expect(
    classify(command("hg push origin main"), shared, narrow, HOME),
  ).toEqual(said("check", "Matched hg push*"));
  expect(classify(command("hg status"), shared, narrow, HOME).tier).toBe(
    "allow",
  );
});

test("a project's own deny tightens a shared allow", () => {
  const narrow = own({ bash: { deny: ["bun run deploy*"] } });
  expect(
    classify(
      command("bun run deploy --prod"),
      commands(["bun *"], [], [], []),
      narrow,
      HOME,
    ),
  ).toEqual(said("deny", "Matched bun run deploy*"));
});

test("a project's own rules narrow commands only, never a call to a tool", () => {
  const narrow = own({ tend: { tend: { deny: ["board.*"] } } });
  expect(
    classify(toolCall("board.patch", {}), tools(["board.*"]), narrow, HOME)
      .tier,
  ).toBe("allow");
});

test("a project file that is not well formed narrows nothing, and one that is reads only its bash lists", () => {
  const malformed: readonly Json[] = [
    ["hg *"],
    { bash: "everything" },
    { bash: { deny: "make *" } },
    { bash: { check: [""] } },
    { bash: { allow: [1] } },
    { bash: { pushAllowBranches: "main" } },
  ];
  for (const file of malformed) expect(narrowing(file)).toBeNull();
  expect(
    own({
      reviewer: {},
      tend: "anything",
      bash: { deny: ["make *"], models: 3 },
    }).commands,
  ).toEqual({ allow: [], deny: ["make *"], check: [], denyAbsolute: [] });
});

test("a program's own call is judged by the list of its kind, its path landed in its folder with .. taken as written", () => {
  const rules = rulesOf({
    tend: {
      edit: {
        allow: ["{cwd}/*", "/tmp/*"],
        denyAbsolute: ["*/.env", "~/.ssh/*"],
      },
      read: { allow: ["*"] },
      other: { allow: ["TodoWrite *"] },
    },
  });
  const judged = (
    kind: Parameters<typeof programCall>[0],
    subject: string | null,
  ): Classified => classify(programCall(kind, subject), rules, null, HOME);
  const unread = said("check", UNREAD);
  expect(judged("edit", `${CWD}/hello.txt`)).toEqual(
    said("allow", "Matched {cwd}/*"),
  );
  expect(judged("edit", "notes/a.md")).toEqual(
    said("allow", "Matched {cwd}/*"),
  );
  expect(judged("edit", `${CWD}/../../etc/hosts`)).toEqual(
    said("check", UNMATCHED),
  );
  expect(judged("edit", `${CWD}/.env`)).toEqual(
    said("deny", "Matched absolute deny */.env"),
  );
  expect(judged("edit", `${HOME}/.ssh/config`)).toEqual(
    said("deny", "Matched absolute deny ~/.ssh/*"),
  );
  expect(judged("edit", "~/.ssh/config")).toEqual(
    said("deny", "Matched absolute deny ~/.ssh/*"),
  );
  expect(judged("edit", "~")).toEqual(said("check", UNMATCHED));
  expect(judged("edit", "~root/.profile")).toEqual(unread);
  expect(judged("edit", null)).toEqual(unread);
  expect(judged("read", "/etc/hosts")).toEqual(said("allow", "Matched *"));
  expect(judged("other", "TodoWrite {}")).toEqual(
    said("allow", "Matched TodoWrite *"),
  );
  expect(judged("mcp", "mcp__chat__send {}")).toEqual(said("check", UNMATCHED));
});

test("the most specific rule wins, and at equal specificity deny beats check beats allow", () => {
  const rules = standard();
  expect(classify(command("hg status"), rules, null, HOME)).toEqual(
    said("allow", "Matched hg *"),
  );
  expect(
    classify(command("hg push origin person/x"), rules, null, HOME),
  ).toEqual(said("check", "Matched hg push*"));
  expect(
    classify(command("hg push --force origin main"), rules, null, HOME),
  ).toEqual(said("deny", "Matched hg push --force*"));
  expect(classify(command("curl https://x"), rules, null, HOME)).toEqual(
    said("check", UNMATCHED),
  );
  expect(
    tierOf(commands(["make *"], ["make *"], ["make *"], []), "make x"),
  ).toBe("deny");
});

test("at equal specificity and tier, the pattern listed first decides", () => {
  expect(
    classify(
      command("hg status"),
      commands(["hg s*", "hg *s"], [], [], []),
      null,
      HOME,
    ),
  ).toEqual(said("allow", "Matched hg s*"));
});

test("each link of a chain is judged on its own and the strictest wins", () => {
  const rules = standard();
  expect(classify(command("cd /tmp && ls"), rules, null, HOME)).toEqual(
    said("allow", "Every link of the chain is allowed."),
  );
  expect(
    classify(command("cd /tmp;hg push --force origin main"), rules, null, HOME),
  ).toEqual(
    said(
      "deny",
      "Matched hg push --force* (segment: hg push --force origin main)",
    ),
  );
  expect(tierOf(rules, "ls && curl https://x")).toBe("check");
});

test("pipes, background jobs and new lines split the chain too", () => {
  const rules = standard();
  expect(tierOf(rules, "ls | sh -c 'curl x'")).toBe("check");
  expect(tierOf(rules, "ls & curl https://x")).toBe("check");
  expect(tierOf(rules, "ls\nhg push --force origin main")).toBe("deny");
  expect(tierOf(rules, "ls | hg status")).toBe("allow");
});

test("a substitution or file redirection is never allowed by a pattern", () => {
  const rules = standard();
  for (const line of [
    "ls $(curl x)",
    "ls `curl x`",
    "ls <(curl x)",
    "hg status > ~/.bashrc",
    "hg status >> /etc/hosts",
  ]) {
    expect(classify(command(line), rules, null, HOME)).toEqual(
      said("check", UNVOUCHED),
    );
  }
  expect(tierOf(rules, "hg status 2>&1")).toBe("allow");
  expect(tierOf(rules, "hg status > /dev/null")).toBe("allow");
  expect(tierOf(rules, "hg status &>/dev/null")).toBe("allow");
  expect(tierOf(rules, "hg push --force origin main > /tmp/x")).toBe("deny");
});

test("a redirection is harmless only as a whole word", () => {
  const rules = standard();
  for (const line of [
    "hg status 2>&1x",
    "hg status > /dev/nullX",
    "hg status &>/dev/null.log",
    "hg status >/dev/null/x",
    "hg status >&1.out",
    "hg status >&1 x",
    "hg status >&1\u000cx",
    "hg status >/dev/null\r",
  ]) {
    expect(tierOf(rules, line)).toBe("check");
  }
  expect(tierOf(rules, "hg status >/dev/null 2>&1")).toBe("allow");
  expect(tierOf(rules, "hg status 2>&1; ls >/dev/null")).toBe("allow");
  expect(tierOf(rules, "hg status 2>&1|ls")).toBe("allow");
  expect(tierOf(rules, "hg status 2>&1<in")).toBe("check");
});

test("digits that end a word are part of the word, never the number of a redirection: the rules judge the word the shell runs", () => {
  const exact = commands(
    ["hg push origin feature", "psql *"],
    ["*prod-db-1*"],
    [],
    [],
  );
  expect(tierOf(exact, "hg push origin feature 2>/dev/null")).toBe("allow");
  expect(tierOf(exact, "hg push origin feature2>/dev/null")).toBe("check");
  expect(tierOf(exact, "hg push origin feature2>&1")).toBe("check");
  expect(tierOf(exact, "hg push origin 'feature'2>/dev/null")).toBe("check");
  expect(tierOf(exact, "psql prod-db-1>/dev/null")).toBe("deny");
  expect(tierOf(exact, "psql prod-db-1&>/dev/null")).toBe("deny");
  expect(tierOf(exact, "psql staging 2>/dev/null")).toBe("allow");
});

test("an ampersand or a line end always ends a link: no redirection swallows it, so the command after it is judged", () => {
  const rules = standard();
  expect(tierOf(rules, "ls &2>/dev/null hg push --force")).toBe("deny");
  expect(tierOf(rules, "ls &>/dev/null hg push --force")).toBe("deny");
  expect(tierOf(rules, "ls & 2>/dev/null hg push --force")).toBe("deny");
  expect(tierOf(rules, "ls\n2>/dev/null hg push --force")).toBe("deny");
  expect(tierOf(rules, "ls\r\n>/dev/null hg push --force")).toBe("deny");
  expect(tierOf(rules, "ls;2>&1 hg push --force")).toBe("deny");
  expect(tierOf(rules, "ls >\n/dev/null hg push --force")).toBe("check");
  expect(tierOf(rules, "hg status &>/dev/null")).toBe("allow");
  expect(tierOf(rules, "hg status 2>&1 &")).toBe("allow");
});

test("a deny judges a link with its quoting gone too: a quote or a backslash inside a word does not turn a refusal into a review", () => {
  const rules = standard();
  for (const line of [
    'hg push --for"ce"',
    "hg push --f'orce' origin",
    'h"g" push --force',
    "hg push --forc\\e",
    'hg "push" --force',
  ]) {
    expect(tierOf(rules, line)).toBe("deny");
  }
  expect(tierOf(rules, 'hg commit -m "push --force later"')).toBe("allow");
  expect(tierOf(rules, 'hg log "--force"')).toBe("allow");
});

test("a command that shells read two ways is judged both ways, and the stricter stands", () => {
  const rules = standard();
  expect(tierOf(rules, "hg &>/dev/null push --force")).toBe("deny");
  expect(tierOf(rules, "hg &>>/dev/null push --force")).toBe("deny");
  expect(tierOf(rules, "hg &> /dev/null push --force")).toBe("deny");
  expect(tierOf(rules, "hg status &>/dev/null")).toBe("allow");
  expect(tierOf(rules, "hg status &>/dev/null; ls")).toBe("allow");
});

test("an absolute deny outranks any allow", () => {
  const rules = commands(["hg push origin person/*"], [], [], ["*:main*"]);
  expect(
    classify(command("hg push origin person/x:main"), rules, null, HOME),
  ).toEqual(said("deny", "Matched absolute deny *:main*"));
});

test("an absolute deny judges a link with its quoting gone", () => {
  const rules = commands(["cat *"], [], [], ["* .env"]);
  for (const line of [
    "cat .env",
    'cat ".env"',
    'cat .e"nv"',
    "cat '.env'",
    "cat .e\\nv",
  ]) {
    expect(classify(command(line), rules, null, HOME)).toEqual(
      said("deny", "Matched absolute deny * .env"),
    );
  }
});

test("a pattern cannot vouch for a character that means more than itself to the shell", () => {
  const rules = commands(["cat *", "echo *"], [], [], []);
  for (const line of [
    "cat ?nv",
    "echo a\\;b",
    "cat *",
    "cat {a,b}",
    "echo $HOME",
    'echo "$HOME"',
    "echo ﻿x#y",
    "echo x!",
  ]) {
    expect(classify(command(line), rules, null, HOME)).toEqual(
      said("check", UNVOUCHED),
    );
  }
  expect(classify(command("cat .e[n]v"), rules, null, HOME)).toEqual(
    said("check", GIT_FILES),
  );
  for (const line of [
    "cat README.md",
    "echo 'a;b $HOME'",
    'echo "plain words"',
    "cat ~/notes",
    "echo a=b,c:d+e@f%g",
  ]) {
    expect(classify(command(line), rules, null, HOME).tier).toBe("allow");
  }
});

test("a cwd rule matches the call's own working directory", () => {
  const rules = commands(["cat {cwd}/*"], [], [], []);
  expect(tierOf(rules, "cat /work/tend/README.md")).toBe("allow");
  expect(tierOf(rules, "cat /etc/passwd")).toBe("check");
});

test("a cwd rule matches nothing when the call has no working directory", () => {
  expect(
    classify(toolCall("board.patch", {}), tools(["*{cwd}*"]), null, HOME),
  ).toEqual(said("check", UNMATCHED));
});

test("a home rule matches under the person's home, and a tilde elsewhere in a pattern is a plain character", () => {
  const rules = commands(["*"], [], [], ["~/.config/tend/*"]);
  expect(
    classify(command(`${HOME}/.config/tend/x.sh`), rules, null, HOME),
  ).toEqual(said("deny", "Matched absolute deny ~/.config/tend/*"));
  expect(tierOf(rules, "/etc/hosts")).toBe("allow");
  const tilde = commands(["cat ~/*"], [], [], []);
  expect(tierOf(tilde, "cat ~/notes")).toBe("allow");
  expect(tierOf(tilde, `cat ${HOME}/notes`)).toBe("check");
});

test("a question mark in a pattern is a plain character", () => {
  const rules = commands(["curl 'https://example.com/a?b=1'"], [], [], []);
  expect(tierOf(rules, "curl 'https://example.com/a?b=1'")).toBe("allow");
  expect(tierOf(rules, "curl 'https://example.com/b=1'")).toBe("check");
});

test("a chain is only a shell idea: a tool call matches whole", () => {
  expect(
    classify(
      toolCall("board.patch", { text: "a && b" }),
      tools(["board.*"]),
      null,
      HOME,
    ).tier,
  ).toBe("allow");
});

test("a separator inside quotes or after a backslash does not split the command", () => {
  const rules = quoting();
  expect(classify(command('grep -n "a\\|b" f'), rules, null, HOME)).toEqual(
    said("allow", "Matched grep*"),
  );
  expect(classify(command("grep -n 'a|b;c&d' f"), rules, null, HOME)).toEqual(
    said("allow", "Matched grep*"),
  );
  for (const line of ['echo "a;b"', 'echo "say \\"x; y\\""'])
    expect(classify(command(line), rules, null, HOME)).toEqual(
      said("allow", "Matched echo*"),
    );
  expect(classify(command("echo a\\;b"), rules, null, HOME)).toEqual(
    said("check", UNVOUCHED),
  );
});

test("unquoted separators still split around quoted words", () => {
  const rules = quoting();
  expect(classify(command("grep x; rm -rf y"), rules, null, HOME)).toEqual(
    said("deny", "Matched rm -rf* (segment: rm -rf y)"),
  );
  expect(tierOf(rules, 'grep "a|b" f && rm -rf y')).toBe("deny");
  expect(tierOf(rules, "echo 'x'|rm -rf y")).toBe("deny");
});

test("specificity counts a pattern's length as the TS Safety measures it", () => {
  expect(
    classify(
      command("echo 😀ab"),
      commands(["*ab*"], ["*😀*"], [], []),
      null,
      HOME,
    ),
  ).toEqual(said("deny", "Matched *😀*"));
});

test("a link collapses only the spaces the shell splits on", () => {
  const rules = standard();
  expect(tierOf(rules, "hg﻿status")).toBe("check");
  expect(tierOf(rules, "hg\u0085status")).toBe("check");
  expect(tierOf(rules, "hg status﻿2>&1")).toBe("check");
  expect(tierOf(rules, "hg status >\u0085/dev/null")).toBe("check");
});

test("a star never reaches across a line separator", () => {
  for (const text of ["a b", "a b"])
    expect(
      classify(
        toolCall("board.patch", { text }),
        tools(["board.*"]),
        null,
        HOME,
      ),
    ).toEqual(said("check", UNMATCHED));
  expect(
    classify(
      toolCall("board.patch", { text: "a\nb" }),
      tools(["board.*"]),
      null,
      HOME,
    ).tier,
  ).toBe("allow");
});

test("a quote that spans a line, ANSI-C or locale quoting, or an unclosed quote splits as if there were no quotes", () => {
  for (const line of [
    "echo # '\nrm -rf y\n'",
    "cat <<EOF\n'\nEOF\nrm -rf y\necho '",
    'echo "a\\\nb"; rm -rf y',
    "echo $'\\'' ; rm -rf y ; echo '",
    'echo $"a; rm -rf y"',
    'echo "a; rm -rf y',
  ]) {
    expect(tierOf(quoting(), line)).toBe("deny");
  }
  expect(tierOf(quoting(), 'echo "a; rm -rf y"')).toBe("allow");
});

test("a substitution inside double quotes is still not vouched for", () => {
  expect(tierOf(quoting(), 'echo "$(rm -rf y; ls)"')).toBe("check");
});

const KEPT_AS_ONE = {
  bash: {
    allow: ["hg *", "ls*"],
    deny: ["hg push --force*"],
    check: ["hg push*"],
    denyAbsolute: ["~/.ssh/*"],
  },
  tend: {
    edit: { allow: ["{cwd}/*"], deny: ["*/.env*"] },
    tend: { allow: ["board.*"], check: ["actions.*"] },
  },
};

const AS_ROWS: Json = [
  { kind: "command", tier: "allow", pattern: "hg *" },
  { kind: "command", tier: "allow", pattern: "ls*" },
  { kind: "command", tier: "deny", pattern: "hg push --force*" },
  { kind: "command", tier: "check", pattern: "hg push*" },
  { kind: "command", tier: "denyAbsolute", pattern: "~/.ssh/*" },
  { kind: "edit", tier: "allow", pattern: "{cwd}/*" },
  { kind: "edit", tier: "deny", pattern: "*/.env*" },
  { kind: "tool", tier: "allow", pattern: "board.*" },
  { kind: "tool", tier: "check", pattern: "actions.*" },
];

test("rules kept as one object and the same rules as rows judge every call the same, and a list may hold the old object as one of its items", () => {
  const calls = [
    command("hg status"),
    command("hg push origin main"),
    command("hg push --force"),
    command("ls -la"),
    command("cat ~/.ssh/id"),
    command("make"),
    programCall("edit", `${CWD}/a.ts`),
    programCall("edit", `${CWD}/.env.local`),
    toolCall("board.patch", {}),
    toolCall("actions.run", {}),
    toolCall("pr.view", {}),
  ];
  const judged = (rules: Rules): readonly Classified[] =>
    calls.map((call) => classify(call, rules, null, HOME));
  expect(judged(rulesOf(AS_ROWS))).toEqual(judged(rulesOf(KEPT_AS_ONE)));
  expect(judged(rulesOf([KEPT_AS_ONE]))).toEqual(judged(rulesOf(KEPT_AS_ONE)));
  expect(
    judged(
      rulesOf([
        KEPT_AS_ONE,
        { kind: "command", tier: "deny", pattern: "make*" },
      ]),
    ).map((one) => one.tier),
  ).toEqual([
    ...judged(rulesOf(KEPT_AS_ONE))
      .slice(0, 5)
      .map((one) => one.tier),
    "deny",
    ...judged(rulesOf(KEPT_AS_ONE))
      .slice(6)
      .map((one) => one.tier),
  ]);
});

test("a row that is not a rule is refused, naming which row and what is wrong with it", () => {
  expect(decodeRules([{ kind: "shell", tier: "allow", pattern: "ls" }])).toBe(
    "rule 1's kind is none of command, tool, edit, read, mcp, web, other",
  );
  expect(
    decodeRules([
      AS_ROWS[0]!,
      { kind: "command", tier: "maybe", pattern: "ls" },
    ]),
  ).toBe("rule 2's tier is none of allow, deny, check, denyAbsolute");
  expect(decodeRules([{ kind: "command", tier: "allow", pattern: " " }])).toBe(
    "rule 1 needs a pattern",
  );
  expect(
    decodeRules([{ kind: "command", tier: "allow", pattern: "ls", bash: {} }]),
  ).toBe('rule 1 takes kind, tier and pattern, not "bash"');
  expect([
    decodeRules(["hg *"]),
    decodeRules([AS_ROWS[0]!, 3]),
    decodeRules([null]),
  ]).toEqual([
    'rule 1 is the text "hg *", and a rule is an object of kind, tier and pattern',
    "rule 2 is the number 3, and a rule is an object of kind, tier and pattern",
    "rule 1 is empty, and a rule is an object of kind, tier and pattern",
  ]);
});

test("a garden's rows add to Home's: they judge what Home's leave open and tighten what Home's allow, and never loosen what Home's refuse or send to the reviewer", () => {
  const home = rulesOf([
    { kind: "command", tier: "deny", pattern: "rm *" },
    { kind: "command", tier: "check", pattern: "hg push*" },
    { kind: "command", tier: "allow", pattern: "ls*" },
  ]);
  const garden = rulesOf([
    { kind: "command", tier: "allow", pattern: "rm -r build" },
    { kind: "command", tier: "allow", pattern: "hg push origin main" },
    { kind: "command", tier: "deny", pattern: "ls -R*" },
    { kind: "command", tier: "allow", pattern: "make*" },
  ]);
  const ruled = (line: string, layers: readonly Rules[]) =>
    ruleOn(command(line), {
      rules: layers,
      narrow: null,
      home: HOME,
      decisions: [],
    });
  const lines = [
    "rm -r build",
    "hg push origin main",
    "ls -R /",
    "ls",
    "make test",
  ];
  expect(lines.map((line) => ruled(line, [home, garden]))).toEqual([
    { kind: "ruled", ruling: { kind: "refuse", reason: "Matched rm *" } },
    { kind: "review", reason: "Matched hg push*" },
    { kind: "ruled", ruling: { kind: "refuse", reason: "Matched ls -R*" } },
    {
      kind: "ruled",
      ruling: { kind: "allow", reason: "Matched ls*", words: null },
    },
    {
      kind: "ruled",
      ruling: { kind: "allow", reason: "Matched make*", words: null },
    },
  ]);
  expect(
    ruled("rm -r build", [
      rulesOf([
        { kind: "command", tier: "deny", pattern: "rm *" },
        { kind: "command", tier: "allow", pattern: "rm -r build" },
      ]),
    ]),
  ).toEqual({
    kind: "ruled",
    ruling: { kind: "allow", reason: "Matched rm -r build", words: null },
  });
});

test("a quoted file name does not send a command to the reviewer: a quote inside a word re-spells only the program's name", () => {
  const rules = commands(["ls*", "wc*", "cat *"], [], [], []);
  expect(
    classify(command('ls ~/x/; wc -l ~/x/"a b.md"'), rules, null, HOME),
  ).toEqual(said("allow", "Every link of the chain is allowed."));
  expect(classify(command("cat a'b'"), rules, null, HOME).tier).toBe("allow");
  expect(tierOf(rules, 'w"c" -l f')).toBe("check");
  expect(
    classify(command('w"c" -l f'), commands(["w*"], [], [], []), null, HOME),
  ).toEqual(said("check", UNVOUCHED));
});

test("a forced push with a quote inside the program's name is still refused", () => {
  const rules = commands(["git*"], ["git push --force*"], [], []);
  expect(tierOf(rules, 'g"it" push --force origin x')).toBe("deny");
});

test("a quote in a later word does not slip a call past a rule that sends it to the reviewer", () => {
  for (const line of [
    'hg "push" origin',
    "hg pu'sh' origin",
    'hg push "origin"',
  ])
    expect(classify(command(line), standard(), null, HOME)).toEqual(
      said("check", "Matched hg push*"),
    );
});

test("a skill load is allowed by the old file's tend.other list", () => {
  const rules = rulesOf({
    bash: { allow: ["ls*"] },
    tend: { other: { allow: ["Skill *", "ToolSearch *"] } },
  });
  expect(
    classify(
      programCall("other", 'Skill {"skill":"x"}', "Skill"),
      rules,
      null,
      HOME,
    ),
  ).toEqual(said("allow", "Matched Skill *"));
});
