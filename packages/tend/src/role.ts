import {
  ComponentId,
  isOneWord,
  PALETTES,
  RoleId,
  SkillName,
  type ProgramTools,
  type RolePalette,
  type RoleWorksIn,
  type Skill,
} from "../../protocol/src/index";
import {
  declared,
  listed,
  listensOf,
  once,
  oneLine,
  ownedBy,
  spelledAs,
  words,
  type Fault,
  type Listener,
  type Listening,
  type SecretDecl,
  type SecretDeclaration,
  type SettingDecl,
  type SettingDeclaration,
} from "./declare";
import { CallName, ToolkitId } from "./ids";

export type WorksIn =
  | { readonly kind: "folder" }
  | { readonly kind: "worktree" }
  | { readonly kind: "reading" };

export type WorksInDeclaration = WorksIn;

export const shownWorksIn = (worksIn: WorksIn): RoleWorksIn =>
  worksIn.kind === "worktree" ? "worktree" : "folder";

export type UnplacedBoard = {
  readonly kind: "unplaced";
  readonly field: "board" | "template";
  readonly written: string;
};

export type RoleBoard = ComponentId | UnplacedBoard;

export type Role = {
  readonly id: RoleId;
  readonly tools: readonly CallName[];
  readonly baseTools: "all" | "none";
  readonly carries: readonly ToolkitId[];
  readonly listens: readonly Listener[];
  readonly skills: readonly Skill[];
  readonly settings: readonly SettingDecl[];
  readonly secrets: readonly SecretDecl[];
  readonly board: RoleBoard;
  readonly helpers: readonly RoleId[];
  readonly worksIn: WorksIn;
  readonly programTools: ProgramTools;
  readonly palette: RolePalette;
  readonly offeredFirst: boolean;
};

export type SkillDeclaration = {
  readonly name: string;
  readonly description: string;
  readonly body: string;
};

type RoleTools = readonly string[] | { readonly only: readonly string[] };

export type RoleDeclaration<
  Ls extends readonly unknown[] = readonly unknown[],
> = {
  readonly id: string;
  readonly tools: RoleTools;
  readonly listens: Listening<Ls>;
  readonly skills: readonly SkillDeclaration[];
  readonly settings: readonly SettingDeclaration[];
  readonly secrets: readonly SecretDeclaration[];
  readonly board: string;
  readonly helpers: readonly string[];
  readonly carries: readonly string[];
  readonly worksIn: WorksInDeclaration;
  readonly programTools: ProgramTools;
  readonly palette: RolePalette;
  readonly offeredFirst: boolean;
};

const skillFile = (name: string, description: string, body: string): string =>
  `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}`;

export const skillText = (skill: Skill): string => {
  const at = skill.body.indexOf("\n---\n\n");
  return at < 0 ? skill.body : skill.body.slice(at + 6);
};

export const skillDescription = (skill: Skill): string =>
  JSON.parse(/^description: (.*)$/m.exec(skill.body)?.[1] ?? '""') as string;

const OPENING = "role";

export const isOpening = (skill: Skill): boolean =>
  String(skill.name) === OPENING;

export type Startable = {
  readonly role: RoleId;
  readonly description: string | null;
  readonly picks: readonly CallName[];
  readonly holds: readonly CallName[];
  readonly palette: RolePalette;
};

export type RoleOffered = Omit<Startable, "holds">;

export const startableOf = (role: Role): RoleOffered => {
  const opening = role.skills.find(isOpening);
  return {
    role: role.id,
    description: opening === undefined ? null : skillDescription(opening),
    picks: role.tools,
    palette: role.palette,
  };
};

export const startableLines = (
  roles: readonly RoleOffered[],
): readonly string[] =>
  roles.map((one) =>
    one.description === null
      ? `- ${one.role}`
      : `- ${one.role}: ${one.description}`,
  );

export const noRoleWords = (
  asked: string,
  roles: readonly RoleOffered[],
): string =>
  [
    `no role is called ${asked}: you can start these roles:`,
    ...startableLines(roles),
  ].join("\n");

const BOARD_WORDS =
  'must name the component the board starts from, with its toolkit, as board: "board.garden"';

const RENAMED_BOARD =
  'is named board now, and names the component the board starts from with its toolkit, as board: "board.garden"';

const boardOf = (declaration: object, fault: Fault): RoleBoard => {
  const written = declaration as {
    readonly board?: unknown;
    readonly template?: unknown;
  };
  if ("template" in declaration)
    return typeof written.template === "string" && written.template !== ""
      ? { kind: "unplaced", field: "template", written: written.template }
      : fault("template", RENAMED_BOARD);
  const board = written.board;
  if (typeof board !== "string") return fault("board", BOARD_WORDS);
  if (isOneWord(board))
    return { kind: "unplaced", field: "board", written: board };
  const parsed = ComponentId.parse(board);
  return parsed.kind === "id"
    ? parsed.id
    : fault(
        "board",
        `${JSON.stringify(board)} names no component: ${BOARD_WORDS}`,
      );
};

const worksInOf = (worksIn: unknown, fault: Fault): WorksIn => {
  const declared = worksIn as { readonly kind?: unknown } | null | undefined;
  if (
    declared?.kind !== "folder" &&
    declared?.kind !== "worktree" &&
    declared?.kind !== "reading"
  )
    return fault(
      "worksIn",
      'must be { kind: "folder" }, { kind: "worktree" } or { kind: "reading" }',
    );
  if ("repository" in declared)
    return fault(
      "worksIn.repository",
      'is chosen for each garden, on its board, and never named by a role: write { kind: "worktree" }',
    );
  return { kind: declared.kind };
};

const toolsPicked = (
  said: RoleTools,
  fault: Fault,
): Pick<Role, "tools" | "baseTools"> => {
  const only = typeof said === "object" && said !== null && "only" in said;
  const field = only ? "tools.only" : "tools";
  const tools = listed<string>(only ? said.only : said, field, fault).map(
    (tool, index) => spelledAs(CallName, tool, `${field}[${index}]`, fault),
  );
  once(tools, field, fault);
  return { tools, baseTools: only ? "none" : "all" };
};

const PROGRAM_TOOLS_WORDS =
  'must say which of its program\'s own tools (reading files, a shell, the web) the role holds: "all", or "none" for a role whose Tendies call only Tend\'s tools';

const programToolsOf = (said: unknown, fault: Fault): ProgramTools =>
  said === "all" || said === "none"
    ? said
    : fault("programTools", PROGRAM_TOOLS_WORDS);

const PALETTE_LINE = `the line palette: "role-1" for the colours its Tendies wear, with any one of ${new Intl.ListFormat("en-GB", { type: "disjunction" }).format(PALETTES.map((palette) => JSON.stringify(palette)))} in its quotes`;

const OFFERED_FIRST_LINE =
  "the line offeredFirst: false, or true when New Tendy offers this role first";

type Facts = Pick<Role, "palette" | "offeredFirst">;

const factsOf = (
  declaration: { readonly palette: unknown; readonly offeredFirst: unknown },
  fault: Fault,
): Facts => {
  const palette = PALETTES.find((one) => one === declaration.palette);
  const offeredFirst =
    typeof declaration.offeredFirst === "boolean"
      ? declaration.offeredFirst
      : null;
  if (palette !== undefined && offeredFirst !== null)
    return { palette, offeredFirst };
  const lacking = [
    ...(palette === undefined
      ? [{ field: "palette", line: PALETTE_LINE }]
      : []),
    ...(offeredFirst === null
      ? [{ field: "offeredFirst", line: OFFERED_FIRST_LINE }]
      : []),
  ];
  return fault(
    lacking.map((one) => one.field).join(" and "),
    `${lacking.length === 1 ? "is" : "are"} needed: add ${lacking.map((one) => one.line).join(", and ")}`,
  );
};

const SUPERVISING_IS_A_TOOLKITS =
  "is a toolkit's to declare, never a role's: a toolkit says what it supervises in its own supervises, and every role holds it";

export const skillOf = (
  skill: SkillDeclaration,
  field: string,
  fault: Fault,
): Skill => {
  const name = spelledAs(SkillName, skill.name, `${field}.name`, fault);
  return {
    name,
    body: skillFile(
      name,
      oneLine(skill.description, `${field}.description`, fault),
      words(skill.body, `${field}.body`, fault),
    ),
  };
};

export const skillsOf = (declared: unknown, fault: Fault): readonly Skill[] => {
  const skills = listed<SkillDeclaration>(declared, "skills", fault).map(
    (skill, index) => skillOf(skill, `skills[${index}]`, fault),
  );
  once(
    skills.map((skill) => skill.name),
    "skills",
    fault,
  );
  return skills;
};

export const defineRole = <const Ls extends readonly unknown[]>(
  declaration: RoleDeclaration<Ls>,
): Role =>
  declared("role", declaration.id, (fault) => {
    const id = spelledAs(RoleId, declaration.id, "id", fault);
    if ("supervises" in declaration)
      fault("supervises", SUPERVISING_IS_A_TOOLKITS);
    if ("supervisedBy" in declaration)
      fault("supervisedBy", SUPERVISING_IS_A_TOOLKITS);
    const picks = toolsPicked(declaration.tools, fault);
    const carrying = Array.isArray(declaration.carries)
      ? declaration.carries
      : fault(
          "carries",
          "must be a list of the toolkits the role carries whole: [] when it carries none",
        );
    const carries = carrying.map((toolkit, index) =>
      spelledAs(ToolkitId, toolkit, `carries[${index}]`, fault),
    );
    once(carries, "carries", fault);
    const skills = skillsOf(declaration.skills, fault);
    const { settings, secrets } = ownedBy(id, declaration, fault);
    const helpers = listed<string>(declaration.helpers, "helpers", fault).map(
      (helper, index) => spelledAs(RoleId, helper, `helpers[${index}]`, fault),
    );
    once(helpers, "helpers", fault);
    return {
      id,
      ...picks,
      carries,
      listens: listensOf(declaration.listens, fault),
      skills,
      settings,
      secrets,
      board: boardOf(declaration, fault),
      helpers,
      worksIn: worksInOf(declaration.worksIn, fault),
      programTools: programToolsOf(declaration.programTools, fault),
      ...factsOf(declaration, fault),
    };
  });
