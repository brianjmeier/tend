import json
import pathlib
import shutil
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent
DIST = ROOT.parent

CHECKS = [
    {
        'id': 'task-completion', 'title': 'Follow the primary task to its result', 'kind': 'Behavior',
        'purpose': 'A clear interface earns its hierarchy by helping someone finish a job. Test the outcome, including the recoverable failure, rather than the presence of decorative components.',
        'expected': 'A named action produces its intended result; a refusal preserves input and explains the next useful step.',
        'filename': 'primary-task.spec.ts',
        'code': """import { test, expect } from '@playwright/test';

test('a person can create and find a project', async ({ page }) => {
  await page.goto('/projects');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByLabel('Project name').fill('October launch');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'October launch' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Project created');
});

// Add a refused-server-response case using your actual API route.
// Assert the name is retained, the error names the cause, and retry works.
// Run in the existing project: ./node_modules/.bin/playwright test primary-task.spec.ts""",
        'limit': 'Example labels and routes must match your product. This verifies a workflow; it does not establish visual quality.',
        'links': [{'title': 'Playwright assertions', 'url': 'https://playwright.dev/docs/test-assertions'}]
    },
    {
        'id': 'responsive-content', 'title': 'Stress the layout with real content', 'kind': 'Layout',
        'purpose': 'Responsive design is a negotiation between content, priority, and available space. Use narrow widths and awkward data to reveal what the layout has been assuming.',
        'expected': 'At 320, 768, and 1440 CSS pixels, primary actions remain usable; the document does not overflow horizontally. Intentionally scrolling tables need separate inspection.',
        'filename': 'responsive-content.spec.ts',
        'code': """import { test, expect } from '@playwright/test';

for (const width of [320, 768, 1440]) {
  test(`projects remain usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/projects?fixture=long-content');
    await expect(page.getByRole('button', { name: 'New project' })).toBeVisible();
    const geometry = await page.evaluate(() => ({
      content: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(geometry.content).toBeLessThanOrEqual(geometry.viewport);
    await page.screenshot({ path: `evidence/projects-${width}.png`, fullPage: true });
  });
}
// Fixture should include long names, large amounts, zero rows, and missing images.
// Also inspect at 200% zoom and the equivalent narrow reflow width.""",
        'limit': 'No overflow is necessary but insufficient. Screenshots and task testing must confirm meaningful order and readable content.',
        'links': [{'title': 'W3C reflow', 'url': 'https://www.w3.org/WAI/WCAG22/Understanding/reflow.html'}]
    },
    {
        'id': 'keyboard-focus', 'title': 'Make focus follow the interaction', 'kind': 'Interaction',
        'purpose': 'A pointer screenshot cannot reveal where keyboard users are stranded. Follow focus into a dialog, through its controls, and back to the invoking action.',
        'expected': 'The dialog receives focus, Escape dismisses it, focus returns to its trigger, and every action has a visible keyboard focus indicator.',
        'filename': 'keyboard-focus.spec.ts',
        'code': """import { test, expect } from '@playwright/test';

test('dialog returns focus to its trigger', async ({ page }) => {
  await page.goto('/projects');
  const trigger = page.getByRole('button', { name: 'New project', exact: true });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByLabel('Project name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(trigger).toBeFocused();
});
// Manually Tab through the entire flow and inspect the visible focus ring.
// Confirm no trap, no off-screen focused control, and no hover-only actions.""",
        'limit': 'A dialog may intentionally focus a heading instead of its first field; adapt the expectation to the content and documented focus decision.',
        'links': [{'title': 'W3C dialog pattern', 'url': 'https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/'}]
    },
    {
        'id': 'semantic-accessibility', 'title': 'Check semantics, then inspect meaning', 'kind': 'Accessibility',
        'purpose': 'The accessibility tree should communicate the same action and structure as the pixels. Pair an automated scan with a direct reading of labels, order, and live feedback.',
        'expected': 'No violations in the scanned state; labels describe actions and results are announced without unnecessary interruptions.',
        'filename': 'semantics.spec.ts',
        'code': """import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('projects expose their meaning', async ({ page }) => {
  await page.goto('/projects');
  const result = await new AxeBuilder({ page }).analyze();
  expect(result.violations).toEqual([]);
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New project' })).toBeVisible();
});
// Repeat the scan in open menus, dialogs, errors, and empty states.
// Inspect with a screen reader: heading structure, names, state, announcements.""",
        'limit': 'Requires existing axe dependency. A zero-violation scan is not an accessibility conformance claim.',
        'links': [{'title': 'Playwright accessibility testing', 'url': 'https://playwright.dev/docs/accessibility-testing'}]
    },
    {
        'id': 'color-contrast', 'title': 'Measure color in its actual role', 'kind': 'Color',
        'purpose': 'Color supports meaning only when the foreground remains distinguishable from its actual composited background. Evaluate text, controls, focus, and semantic states separately.',
        'expected': 'WCAG AA text contrast is at least 4.5:1, or 3:1 for qualifying large text. Relevant control boundaries and state indicators require 3:1 under the non-text criterion and its exceptions.',
        'filename': 'contrast.js',
        'code': """// Opaque sRGB hex colors only. Resolve opacity, gradients and overlays first.
function luminance(hex) {
  const rgb = hex.replace('#', '').match(/../g).map(x => parseInt(x, 16) / 255);
  const [r, g, b] = rgb.map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}
console.log(contrast('#606558', '#f6f5ef').toFixed(2));
// Run: node contrast.js
// Compare every actual text/state pair, including dark mode and disabled states.
// Use labels/icons as well as color to communicate success, error and selection.""",
        'limit': 'Do not round a failing ratio into a pass. Large text is at least 18pt regular or 14pt bold; inactive controls have specific exceptions.',
        'links': [
            {'title': 'W3C text contrast', 'url': 'https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html'},
            {'title': 'W3C non-text contrast', 'url': 'https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html'}]
    },
    {
        'id': 'motion-states', 'title': 'Verify motion and its quiet equivalent', 'kind': 'Motion',
        'purpose': 'Animation should explain state, location, or causality. Its reduced-motion version must communicate the same result without relying on travel or repeated movement.',
        'expected': 'The result is understandable with reduced motion, repeated actions do not overlap, and exits do not strand focus or leave invisible hit targets.',
        'filename': 'motion-states.spec.ts',
        'code': """import { test, expect } from '@playwright/test';

test('navigation remains clear with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/projects');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
});

/* In CSS, target the component rather than erasing every transition globally:
@media (prefers-reduced-motion: reduce) {
  .drawer { transition: none; }
  .decorative-loop { animation: none; }
}
*/""",
        'limit': 'State assertions do not assess motion quality. Inspect normal motion, interruptions, rapid reversal, and reduced motion directly.',
        'links': [{'title': 'MDN reduced motion', 'url': 'https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion'}]
    },
    {
        'id': 'state-matrix', 'title': 'Exercise the component’s complete state model', 'kind': 'Reliability',
        'purpose': 'A beautiful default state says little about slow, missing, or refused work. Build states from the resource lifecycle and give each a useful next step.',
        'expected': 'Loading is distinct from empty; failures preserve context; retries cannot duplicate an operation; disabled controls explain what is missing.',
        'filename': 'state-evidence.md',
        'code': """Use your existing fixture or request-interception seam to produce:

loading   → stable geometry, clear pending feedback
empty     → reason for absence + useful first action
success   → result appears + feedback names the completed action
error     → speakable cause + retained input + recoverable next action
partial   → available content remains useful + missing data is named
long data → large counts, long names, translated labels, missing media

For each relevant state:
  capture the viewport and accessibility tree;
  perform the primary action using keyboard and pointer;
  record the actual result and recovery, not just a screenshot.

Network race: submit twice while pending. Observe one intended operation.
Do not claim that a disabled button alone proves backend idempotency.""",
        'limit': 'A state inventory is evidence planning, not the skill. Choose the states that the component can actually enter.',
        'links': []
    },
    {
        'id': 'gesture-alternative', 'title': 'Give gestures a discoverable alternative', 'kind': 'Mobile',
        'purpose': 'Swiping and dragging can reduce effort for fluent users, while hiding the action from everyone else. Preserve the same operation through an ordinary visible control.',
        'expected': 'The same action is available without a complex path gesture or drag. Targets meet the applicable size criterion; common 44px comfort targets are a design choice, not WCAG AA’s blanket minimum.',
        'filename': 'gesture-alternative.spec.ts',
        'code': """import { test, expect } from '@playwright/test';

test('archive is available without swiping', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/messages');
  const row = page.getByRole('listitem').filter({ hasText: 'October launch' });
  await row.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Archived');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(row).toBeVisible();
});
// On a real touch device: test scroll vs swipe intent, cancellation and reversal.
// Measure hit areas, not icon glyphs. WCAG 2.2 AA target size is 24x24 CSS px
// with specified spacing and other exceptions; 44x44 is the enhanced criterion.""",
        'limit': 'A desktop emulated viewport is not touch-device verification. Irreversible actions need an appropriate recovery or confirmation decision.',
        'links': [
            {'title': 'W3C pointer gestures', 'url': 'https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html'},
            {'title': 'W3C target size', 'url': 'https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html'}]
    }
]

def write_library(skills, videos, coverage):
    library = {'title': 'Design Fieldnotes', 'date': '2026-10-04', 'channel': 'https://www.youtube.com/@KoleJain', 'skills': skills, 'videos': videos, 'checks': CHECKS, 'coverage': coverage}
    DIST.mkdir(parents=True, exist_ok=True)
    (DIST / 'videos.json').write_text(json.dumps(videos, indent=2, ensure_ascii=False))
    for s in skills:
        folder = DIST / 'skills' / s['id']
        folder.mkdir(parents=True, exist_ok=True)
        description=json.dumps(s['summary'],ensure_ascii=False)
        pieces = [f"---\nname: {s['id']}\ndescription: {description}\n---\n", f"# {s['title']}", '## Mental model', *s['model'], '## When this skill applies', s['when'], '## Reasoning', *s['reasoning'], '## Worked example — original implementation adaptation', s['example']['title'], s['example']['before'], s['example']['after']]
        if s['example'].get('code'):
            pieces.append('```css\n' + s['example']['code'] + '\n```')
        pieces += ['## Failure modes', *['- ' + x for x in s['gotchas']], '## Evidence that would support the decision', s['evidence'], '## Verification references', *[f"- [{c['title']}](../../checks/{c['id']}.md)" for c in CHECKS if c['id'] in s['checks']], '## Source moments']
        for src in s['sources']:
            v = next(v for v in videos if v['id'] == src['id'])
            pieces.append(f"- [{v['title']}](https://www.youtube.com/watch?v={v['id']}&t={int(src['seconds'])}s): {src['lesson']}")
        pieces += ['## Related skills', *[f'- [{id}](../{id}/SKILL.md)' for id in s['related']], 'Source moments are attributed teaching. Examples, reasoning, and verification are our original agent-oriented adaptations. Read the source ledger for review limits.']
        s['markdown'] = '\n\n'.join(pieces) + '\n'
        (folder / 'SKILL.md').write_text(s['markdown'])
    index = DIST / 'skills/index'
    index.mkdir(parents=True, exist_ok=True)
    indextext = """---
name: design-fieldnotes
description: Choose a relevant UX/UI concept skill when building or changing an interface, using product intent, evidence, and contextual judgment.
---

# Design Fieldnotes — agent entry point

This is a concept library synthesized from Kole Jain's public video catalog.
Understand the user outcome before choosing a skill. The concept teaches a mechanism;
the linked verification method helps determine whether your implementation expresses it.
Read the smallest relevant skill in full rather than applying every rule to every screen.

Bring the primary user task, real content, current code and platform constraints.
Explain the mechanism you intend to change. Offer a concrete before/after example and
identify evidence that would falsify your design decision. Implement in the existing
system, observe the result, and report material limitations. Aesthetic suggestions are
contextual; accessibility standards are attributed separately. Do not treat sponsor
recommendations, tools in old tutorials, or trend observations as mandatory choices.

## Route by the problem

"""
    indextext += '\n'.join(f"- [{s['title']}](../{s['id']}/SKILL.md): {s['when']}" for s in skills)
    indextext += '\n\n## Evidence\n\n' + coverage['long'] + '\n\n' + coverage['method'] + '\n\n' + coverage['limits'] + '\n\n[Structured library](../../library.json) · [Source ledger](../../videos.json)\n'
    (index / 'SKILL.md').write_text(indextext)
    checksdir = DIST / 'checks'
    checksdir.mkdir(exist_ok=True)
    for c in CHECKS:
        (checksdir / (c['id'] + '.md')).write_text(f"# {c['title']}\n\n{c['purpose']}\n\nExpected evidence: {c['expected']}\n\n```\n{c['code']}\n```\n\n{c['limit']}\n\n" + '\n'.join(f"[{l['title']}]({l['url']})" for l in c['links']) + '\n')
    (DIST / 'llms.txt').write_text('# Design Fieldnotes\n\nAgent-first concept skills synthesized from Kole Jain’s public YouTube catalog.\n\n' + coverage['short'] + '\n\n## Entry points\n\n- [Start-here skill](skills/index/SKILL.md)\n- [Structured complete library](library.json)\n- [Per-video evidence ledger](videos.json)\n\n## Concept skills\n\n' + '\n'.join(f"- [{s['title']}](skills/{s['id']}/SKILL.md): {s['summary']}" for s in skills) + '\n')
    (DIST / 'AGENTS.md').write_text(indextext.replace('../../', '').replace('../', 'skills/'))
    (DIST / 'library.json').write_text(json.dumps(library, indent=2, ensure_ascii=False))
    (DIST / 'library.js').write_text('window.FIELDNOTES = ' + json.dumps(library, ensure_ascii=False).replace('</', '<\\/') + ';\n')
    with zipfile.ZipFile(DIST / 'skills.zip', 'w', zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(DIST.glob('skills/**/*.md')):
            archive.write(path, path.relative_to(DIST))
        for path in sorted(checksdir.glob('*.md')):
            archive.write(path, path.relative_to(DIST))
        for file in ['llms.txt', 'videos.json', 'library.json']:
            archive.write(DIST / file, file)
    return library

if __name__ == '__main__':
    data = json.loads((ROOT / 'content.json').read_text())
    result = write_library(data['skills'], data['videos'], data['coverage'])
    template = ROOT / 'index.template.html'
    if template.exists():
        html=template.read_text().replace('<link rel="stylesheet" href="styles.css">', '<style>\n'+(DIST/'styles.css').read_text()+'\n</style>')
        html=html.replace('<script defer src="library.js"></script>','').replace('<script defer src="app.js"></script>','')
        scripts='<script>\n'+(DIST/'library.js').read_text()+'\n</script>\n<script>\n'+(DIST/'app.js').read_text()+'\n</script>\n'
        (DIST/'index.html').write_text(html.replace('</body>',scripts+'</body>'))
    print(json.dumps({'skills': len(result['skills']), 'videos': len(result['videos']), 'full_transcripts': sum(v['transcriptFull'] for v in result['videos'])}))
