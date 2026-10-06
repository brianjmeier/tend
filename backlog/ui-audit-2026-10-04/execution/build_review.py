from pathlib import Path
import html
import json
from collections import Counter

ROOT = Path(__file__).resolve().parent
report = json.loads((ROOT / 'changes.json').read_text())
escape = lambda value: html.escape(str(value), quote=True)
all_findings = report['findings'] + report.get('additionalFindings', [])
counts = Counter(f['state'] for f in all_findings)
original_count = len(report['findings'])
followup_count = len(report.get('additionalFindings', []))
coverage_label = f"{original_count} original findings plus {followup_count} owner follow-up{'s' if followup_count != 1 else ''}"

def image_frame(case, side):
    reference = case.get(side)
    label = case.get(side + 'Label', side.title())
    if reference:
        return '<figure><a href="' + escape(reference) + '"><img loading="lazy" src="' + escape(reference) + '" alt="' + escape(label + ': ' + case['title']) + '"></a><figcaption>' + escape(label) + ' · ' + escape(case.get('viewport', '')) + '</figcaption></figure>'
    return '<figure class="pending"><p>' + side.title() + ' capture pending</p></figure>'

cards = []
for finding in all_findings:
    cases = []
    for case in finding.get('cases', []):
        cases.append('<section class="case"><h3>' + escape(case['title']) + '</h3><p>' + escape(case.get('change', '')) + '</p><div class="comparison">' + image_frame(case, 'before') + image_frame(case, 'after') + '</div><p class="proof">' + escape(case.get('verification', 'Verification pending')) + '</p></section>')
    reasons = '<p>' + escape(finding['decision']) + '</p>'
    if finding.get('remainingScope'):
        reasons += '<p class="small">Deferred remainder: ' + escape(finding['remainingScope']) + '</p>'
    if finding.get('contextDifferences'):
        reasons += '<p class="small">Comparison context: ' + escape(finding['contextDifferences']) + '</p>'
    discussion = '<details><summary>Decision and questions for later</summary>'
    discussion += '<p><strong>Design advocate:</strong> ' + escape(finding.get('proRationale', finding.get('proRecommendation', 'See advocate-triage.json'))) + '</p>'
    discussion += '<p><strong>Adversarial review:</strong> ' + escape(finding.get('adversarialRationale', finding.get('adversarialRecommendation', 'See adversarial-triage.json'))) + '</p>'
    discussion += '<p><strong>Open question:</strong> ' + escape(finding.get('openQuestion', 'No additional decision recorded.')) + '</p></details>'
    refs = finding.get('sourceRefs', [])
    refs_html = '<details><summary>Source and verification</summary><ul>' + ''.join('<li><code>' + escape(ref) + '</code></li>' for ref in refs) + '</ul><p>' + escape(finding.get('verification', 'Pending current-state verification')) + '</p></details>'
    evidence_refs = finding.get('verificationRefs', [])
    if evidence_refs:
        refs_html += '<p class="small">Proof records: ' + ' · '.join('<a href="' + escape(ref) + '">' + escape(ref) + '</a>' for ref in evidence_refs) + '</p>'
    finding_link = finding.get('ticketRef', '../report/index.html#finding/' + finding['id'])
    cards.append('<article id="' + escape(finding['id']) + '" data-state="' + escape(finding['state']) + '"><div class="card-head"><a href="' + escape(finding_link) + '">' + escape(finding['id']) + '</a><span class="status">' + escape(finding['state']) + '</span></div><h2>' + escape(finding['title']) + '</h2>' + reasons + '<p class="owner">Owner: ' + escape(finding['owner']) + '</p><p class="lenses">Concept lenses: ' + escape(', '.join(finding['skills'])) + '</p>' + ''.join(cases) + discussion + refs_html + '</article>')
options = ''.join('<option value="' + escape(state) + '">' + escape(state) + ' (' + str(count) + ')</option>' for state,count in sorted(counts.items()))
gate_plan = report.get('finalGatePlan', {})
gate_html = '<details><summary>' + escape(gate_plan.get('title', 'Final verification commands — not yet run')) + '</summary><p>' + escape(gate_plan.get('status', 'Pending')) + '</p>'
for gate in gate_plan.get('commands', []):
    gate_html += '<p><strong>' + escape(gate['purpose']) + '</strong> · ' + escape(gate.get('status', 'planned')) + '<br><code>' + escape(gate['command']) + '</code></p>'
    if gate.get('note'):
        gate_html += '<p class="small">' + escape(gate['note']) + '</p>'
gate_html += '<p class="small">' + escape(gate_plan.get('limits', '')) + '</p><details><summary>Targeted wave commands and CI alternative</summary><p>' + escape(gate_plan.get('targetedNote', '')) + '</p>'
for gate in gate_plan.get('targetedWaves', []):
    gate_html += '<p><strong>' + escape(gate['scope']) + '</strong><br><code>' + escape(gate['command']) + '</code></p>'
for command in gate_plan.get('ciAlternative', []):
    gate_html += '<p><code>' + escape(command) + '</code></p>'
gate_html += '<p>' + escape(gate_plan.get('ciAlternativeNote', '')) + '</p></details></details>'
ledger_notes = ''
for limit in report.get('harnessLimitations', []):
    ledger_notes += '<p class="small"><strong>Harness evidence limitation:</strong> ' + escape(limit['observation']) + ' ' + escape(limit['decision']) + ' ' + escape(limit['approvalBoundary']) + '</p>'
ledger_notes += '<details><summary>Canonical tickets and later prototype questions</summary>'
for ticket in report.get('canonicalTicketDispositions', []):
    ledger_notes += '<p><a href="' + escape(ticket['reference']) + '">' + escape(ticket['id']) + '</a> · ' + escape(ticket['canonicalStatus']) + '<br>' + escape(ticket['disposition']) + '<br><span class="small">Next: ' + escape(ticket['next']) + '</span></p>'
for question in report.get('deferredDesignQuestions', []):
    ledger_notes += '<p><strong>' + escape(', '.join(question['findings'])) + '</strong> · ' + escape(question['owner']) + '<br>' + escape(question['question']) + '<br><span class="small">Current default: ' + escape(question['reversibleDefault']) + '</span></p>'
ledger_notes += '</details>'
supplemental = '<section id="phone-followups"><h2>Phone focus follow-ups</h2><p>These are separate, bounded comparisons in the owned iOS Simulator. Safari/WebKit evidence does not establish a packaged Tend mobile-shell pass.</p>'
for case in report.get('supplementalExperiments', []):
    supplemental += '<section class="case"><h3>' + escape(case['title']) + '</h3><p>' + escape(case['change']) + '</p><div class="comparison">' + image_frame(case, 'before') + image_frame(case, 'after') + '</div><p class="proof">' + escape(case['verification']) + '</p></section>'
supplemental += '<p><a href="evidence/ios-simulator-editor-repeat-focus-caveat.jpg">Editor lifecycle regression before correction</a> · <a href="coverage.md">Coverage and deferred work</a> · <a href="finalgates.json">Final scoped verification</a></p></section>'
page = '''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tend — isolated audit work and visual decisions</title><style>
:root{font-family:system-ui,sans-serif;color:#22242a;background:#f5f5f2;line-height:1.55}*{box-sizing:border-box}body{margin:0}header,main{max-width:1280px;margin:auto;padding:30px}header{border-bottom:1px solid #d9dcd8}h1{font-size:32px;line-height:1.15;letter-spacing:-.9px;margin:10px 0}h2{font-size:22px;line-height:1.25;margin:12px 0}h3{font-size:16px;margin:18px 0 8px}a{color:#4650a7;text-underline-offset:3px}p{max-width:100ch;margin:8px 0}nav{display:flex;flex-wrap:wrap;gap:16px;margin-top:18px}.small,.owner,.lenses,.proof{font-size:13px;color:#5d6168}.eyebrow{font-size:12px;letter-spacing:1px;text-transform:uppercase}.filters{display:flex;gap:12px;align-items:center;margin:20px 0}select,input{font:inherit;padding:9px 12px;border:1px solid #c7ccc8;border-radius:6px;background:white}input{flex:1;min-width:0}article{border:1px solid #dadfd9;background:white;border-radius:10px;padding:24px;margin:20px 0;scroll-margin-top:20px}.card-head{display:flex;gap:12px;align-items:center}.card-head>a{font:12px ui-monospace,monospace}.status{font-size:12px;padding:2px 8px;background:#eef0f7;border-radius:4px}.comparison{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:0;border:1px solid #dce0da;border-radius:6px;overflow:hidden;background:#f9faf7}figure img{display:block;width:100%;height:auto}figcaption{padding:8px 12px;font-size:12px}.pending{min-height:120px;display:grid;place-content:center;color:#73777e}code{overflow-wrap:anywhere;font-size:12px}details{border-top:1px solid #e4e7e1;padding-top:12px;margin-top:16px}summary{cursor:pointer;font-size:13px}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid #5b63c9;outline-offset:3px}footer{padding:30px;max-width:1280px;margin:auto;color:#666b72;font-size:12px}@media(max-width:700px){header,main{padding:18px}.comparison{grid-template-columns:1fr}.filters{flex-wrap:wrap}article{padding:18px}h1{font-size:27px}}
</style></head><body><header><div class="eyebrow">Isolated implementation · October 4, 2026</div><h1>The audit, with decisions and visible changes.</h1><p>Quick wins first. Each changed screen keeps its before/after evidence, what changed, why it matters and what was actually verified. Larger architecture questions remain documented for later.</p><p class="small">Baseline: ''' + escape(report['baselineCommit'][:9]) + ''' · status: ''' + escape(report['status']) + ''' · ''' + escape(coverage_label) + '''</p><nav><a href="../report/index.html">Original audit</a><a href="goals.md">Goals and ownership</a><a href="decisions.md">Decision trace</a><a href="changes.json">Agent-readable record</a><a href="../../tendy-companion/spec.md">Tendy resume point</a></nav>''' + ledger_notes + gate_html + '''</header><main><div class="filters"><label for="state">Show</label><select id="state"><option value="all">All findings</option>''' + options + '''</select><input id="search" type="search" aria-label="Search findings" placeholder="Finding, screen or concept…"></div><p id="visible-count" class="small"></p>''' + ''.join(cards) + '''</main><footer>Current isolated evidence will be added as each change is verified. Original alpha.67 captures remain the audit baseline; they are not relabelled as current before evidence. No complete native or external-service coverage is implied.</footer><script>
const state=document.getElementById('state'),query=document.getElementById('search'),cards=[...document.querySelectorAll('article')];function filter(){let shown=0;for(const card of cards){const visible=(state.value==='all'||card.dataset.state===state.value)&&card.textContent.toLowerCase().includes(query.value.toLowerCase());card.hidden=!visible;if(visible)shown++;}document.getElementById('visible-count').textContent=shown+' of '+cards.length+' findings';}state.addEventListener('change',filter);query.addEventListener('input',filter);filter();
</script></body></html>'''
page = page.replace('</main><footer>', supplemental + '</main><footer>')
page = page.replace('Current isolated evidence will be added as each change is verified.', 'Current evidence and scoped dispositions are recorded above.')
page = page.replace('October 4, 2026</div>', 'October 5, 2026</div>')
page = page.replace('<a href="../../tendy-companion/spec.md">Tendy resume point</a>', '<a href="../../tendy-companion/experiment/index.html">Tendy presence experiment</a>')
(ROOT / 'index.html').write_text(page)
print('Built visual decision record with ' + str(len(cards)) + ' entries (' + coverage_label + ').')
