import { ComponentId, isOneWord, RoleId, SkillName, type ProgramTools, type SettingId, type Skill } from "../../protocol/src/index"
import { declared, listed, listensOf, once, oneLine, ownedBy, spelledAs, words, type Fault, type Listener, type Listening, type SecretDecl, type SecretDeclaration, type SettingDecl, type SettingDeclaration } from "./declare"
import { CallName, ToolkitId } from "./ids"

export type WorksIn = { readonly kind: "folder" } | { readonly kind: "worktree"; readonly repository: SettingId }

export type WorksInDeclaration = { readonly kind: "folder" } | { readonly kind: "worktree"; readonly repository: string }

export type UnplacedBoard = { readonly kind: "unplaced"; readonly field: "board" | "template"; readonly written: string }

export type RoleBoard = ComponentId | UnplacedBoard

export type Role = {
  readonly id: RoleId
  readonly tools: readonly CallName[]
  readonly carries: readonly ToolkitId[]
  readonly listens: readonly Listener[]
  readonly skills: readonly Skill[]
  readonly settings: readonly SettingDecl[]
  readonly secrets: readonly SecretDecl[]
  readonly board: RoleBoard
  readonly helpers: readonly RoleId[]
  readonly worksIn: WorksIn
  readonly programTools: ProgramTools
}

export type SkillDeclaration = { readonly name: string; readonly description: string; readonly body: string }

export type RoleDeclaration<Ls extends readonly unknown[] = readonly unknown[]> = {
  readonly id: string
  readonly tools: readonly string[]
  readonly listens: Listening<Ls>
  readonly skills: readonly SkillDeclaration[]
  readonly settings: readonly SettingDeclaration[]
  readonly secrets: readonly SecretDeclaration[]
  readonly board: string
  readonly helpers: readonly string[]
  readonly carries: readonly string[]
  readonly worksIn: WorksInDeclaration
  readonly programTools: ProgramTools
}

const skillFile = (name: string, description: string, body: string): string => `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}`

const BOARD_WORDS = 'must name the component the board starts from, with its toolkit, as board: "board.garden"'

const RENAMED_BOARD = 'is named board now, and names the component the board starts from with its toolkit, as board: "board.garden"'

const boardOf = (declaration: object, fault: Fault): RoleBoard => {
  const written = declaration as { readonly board?: unknown; readonly template?: unknown }
  if ("template" in declaration) return typeof written.template === "string" && written.template !== "" ? { kind: "unplaced", field: "template", written: written.template } : fault("template", RENAMED_BOARD)
  const board = written.board
  if (typeof board !== "string") return fault("board", BOARD_WORDS)
  if (isOneWord(board)) return { kind: "unplaced", field: "board", written: board }
  const parsed = ComponentId.parse(board)
  return parsed.kind === "id" ? parsed.id : fault("board", `${JSON.stringify(board)} names no component: ${BOARD_WORDS}`)
}

const worksInOf = (worksIn: unknown, settings: readonly SettingDecl[], fault: Fault): WorksIn => {
  const declared = worksIn as { readonly kind?: unknown; readonly repository?: unknown } | null | undefined
  if (declared?.kind === "folder") return { kind: "folder" }
  if (declared?.kind !== "worktree") return fault("worksIn", 'must be { kind: "folder" } or { kind: "worktree", repository }')
  const own = settings.find((setting) => setting.id === declared.repository && (setting.control.kind === "text" || setting.control.kind === "repository"))
  if (own === undefined) return fault("worksIn.repository", `${String(declared.repository)} is none of the role's own repository settings: declare it in settings with a control of { kind: "repository" }`)
  return { kind: "worktree", repository: own.id }
}

const PROGRAM_TOOLS_WORDS = 'must say which of its program\'s own tools (reading files, a shell, the web) the role holds: "all", or "none" for a role whose Tendies call only Tend\'s tools'

const programToolsOf = (said: unknown, fault: Fault): ProgramTools => (said === "all" || said === "none" ? said : fault("programTools", PROGRAM_TOOLS_WORDS))

const SUPERVISING_IS_A_TOOLKITS = "is a toolkit's to declare, never a role's: a toolkit says what it supervises in its own supervises, and every role holds it"

export const skillsOf = (declared: unknown, fault: Fault): readonly Skill[] => {
  const skills = listed<SkillDeclaration>(declared, "skills", fault).map((skill, index) => {
    const name = spelledAs(SkillName, skill.name, `skills[${index}].name`, fault)
    return { name, body: skillFile(name, oneLine(skill.description, `skills[${index}].description`, fault), words(skill.body, `skills[${index}].body`, fault)) }
  })
  once(skills.map((skill) => skill.name), "skills", fault)
  return skills
}

export const defineRole = <const Ls extends readonly unknown[]>(declaration: RoleDeclaration<Ls>): Role =>
  declared("role", declaration.id, (fault) => {
    const id = spelledAs(RoleId, declaration.id, "id", fault)
    if ("supervises" in declaration) fault("supervises", SUPERVISING_IS_A_TOOLKITS)
    if ("supervisedBy" in declaration) fault("supervisedBy", SUPERVISING_IS_A_TOOLKITS)
    const tools = listed<string>(declaration.tools, "tools", fault).map((tool, index) => spelledAs(CallName, tool, `tools[${index}]`, fault))
    once(tools, "tools", fault)
    const carrying = Array.isArray(declaration.carries) ? declaration.carries : fault("carries", "must be a list of the toolkits the role carries whole: [] when it carries none")
    const carries = carrying.map((toolkit, index) => spelledAs(ToolkitId, toolkit, `carries[${index}]`, fault))
    once(carries, "carries", fault)
    const skills = skillsOf(declaration.skills, fault)
    const { settings, secrets } = ownedBy(id, declaration, fault)
    const helpers = listed<string>(declaration.helpers, "helpers", fault).map((helper, index) => spelledAs(RoleId, helper, `helpers[${index}]`, fault))
    once(helpers, "helpers", fault)
    return {
      id,
      tools,
      carries,
      listens: listensOf(declaration.listens, fault),
      skills,
      settings,
      secrets,
      board: boardOf(declaration, fault),
      helpers,
      worksIn: worksInOf(declaration.worksIn, settings, fault),
      programTools: programToolsOf(declaration.programTools, fault),
    }
  })
