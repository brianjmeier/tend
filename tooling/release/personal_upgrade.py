"""An edited, user-owned toolkit shared by the old app and its replacement."""
import secrets

TOOLKIT = '''import { defineToolkit, done } from "tend"
import { label } from "../label"

export default defineToolkit({
  id: "lantern", name: label, needs: "Uses the local label.",
  settings: [{
    shownOn: "page", job: "machines", id: "lantern.wick", label: "The lantern's wick", default: "wick",
    control: { kind: "text", trims: true }, refuses: () => null, critical: { why: "it names the wick" },
  }],
  secrets: [], listens: [], words: {}, publishes: {},
  tools: { read: { says: "Reads the label.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("label", label) } },
  base: false, supervises: null, skills: [], components: {},
  ...{ results: [] }, ended: async () => {},
})
'''

OPENS = 'export default defineToolkit({\n'

JOBS = '  jobs: [],\n'

WHY = 'critical: { why: "it names the wick" }'

RUNS = 'critical: { why: "it names the wick", runs: "later" }'

JOBS_FROM = (0, 0, 21)


def written_for(previous):
    return TOOLKIT if previous < JOBS_FROM else TOOLKIT.replace(OPENS, OPENS + JOBS).replace(WHY, RUNS)


def edit_toolkit(root, data, ask, until, daemon, previous):
    folder = root / 'personal'
    (folder / 'toolkits').mkdir(parents=True)
    entry = folder / 'toolkits' / 'lantern.ts'
    label = folder / 'label.ts'
    written = written_for(previous)
    entry.write_text(written)
    label.write_text('export const label = "Lantern"\n')
    title = f"My lantern {secrets.token_hex(10)}"
    label.write_text(f'export const label = "{title}"\n')
    before = {file: file.read_bytes() for file in (entry, label)}
    after = {**before, entry: written_for(JOBS_FROM).encode()}
    chosen = ask('writeHere', {'id': 'code.own', 'value': str(folder)})
    if chosen['kind'] != 'done':
        raise RuntimeError('old daemon refused the personal toolkit folder')
    require_toolkit(title, before, data, ask, until, daemon)
    return title, after


def require_edited_toolkit(edited, data, ask, until, daemon):
    require_toolkit(*edited, data, ask, until, daemon)


def require_toolkit(title, files, data, ask, until, daemon):

    def loaded():
        report = ask('yours', {'machine': 'local'})
        if report['kind'] == 'refused' or report.get('refused'):
            raise RuntimeError(f'personal toolkit refused: {report}')
        return (report['kind'] == 'current' and report['folder'] == str(data.parent / 'personal')
                and title in report['toolkits'])

    until(loaded, 'loading the edited personal toolkit', daemon)
    for file, original in files.items():
        if file.is_symlink() or not file.is_file() or file.read_bytes() != original:
            raise RuntimeError(f'changed personal toolkit file: {file.name}')
