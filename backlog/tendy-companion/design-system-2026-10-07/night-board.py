"""Proposed authored-Day NIGHT specimens, grounded in the pinned main backlog."""
import json
from specimen import *

PIN = 'eefa7d2aeb3896f1f9684e95c1262fbd8354da82'

def stack(*parts):
    return '<div class="stack">'+''.join(parts)+'</div>'

def facts(items):
    return '<div class="night-facts">'+''.join('<div><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong></div>' for label,value in items)+'</div>'

def summary():
    return '<div class="night-summary">'+''.join('<div><strong>'+str(number)+'</strong><span>'+esc(label)+'</span></div>' for number,label in [(10,'Drafts reported'),(4,'Workers awaiting decisions'),(1,'Program request')])+'</div>'

def heading(title, subtitle, controls=''):
    return '<div class="inline"><div class="row-main"><h3>'+esc(title)+'</h3><small>'+esc(subtitle)+'</small></div>'+controls+'</div>'

styles='''<style>
.night-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding:17px 0;border-block:1px solid var(--line);margin-block:14px}.night-summary>div{display:flex;flex-direction:column;gap:3px}.night-summary strong{font-size:27px;font-weight:550}.night-summary span{font-size:12px;color:var(--muted)}.night-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px;padding:13px 0}.night-facts>div{display:flex;flex-direction:column;gap:3px}.night-facts strong{font-size:13px;font-weight:500;overflow-wrap:anywhere}.night-flow{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.night-step{border-left:2px solid #bdc9ad;padding:10px 13px;background:#f8faf5}.night-step small,.night-step strong{display:block;margin-bottom:5px}.night-step p{font-size:12px;color:var(--muted)}.night-companion{width:620px;max-width:100%;margin-inline-start:auto}.night-tray{border:1px solid #c6d3b9;background:#fdfefa;border-radius:24px 19px 24px 20px;padding:16px;flex:1;min-width:0}.night-tray .composer{margin-top:12px}.night-detail{border-top:1px solid var(--line);padding:13px 0}.night-detail strong{display:block;margin-bottom:5px}.night-detail p{font-size:12px;color:var(--muted)}.phone .night-summary{gap:8px}.phone .night-summary strong{font-size:23px}.phone .night-facts,.phone .night-flow{grid-template-columns:1fr}.night-legend{padding-left:16px;line-height:1.7}.night-legend li{padding:3px 0}.night-links{display:flex;gap:10px;flex-wrap:wrap;font-size:12px}
</style>'''

sections=styles
entry=stack(heading('Last night','7 Oct · 00:19–07:00 · America/Buenos_Aires',button('Open results')),summary(),
    '<p class="caption">Recorded cohort: 15 started. Starts are historical activity, not a success score or a live count.</p>',
    row('Morning report','Due 08:00 · the results ledger is available now.',buttons=button('View ledger','quiet')))
sections+=section('01 · Results before the narrative',['Day Reviews','Last night entry · proposed'],
    sample('Ended Night · before the 08:00 sweep',entry,'Proposed NIGHT-08 composition of the recorded cohort. Four waiting workers can contain more than four individual questions.')+
    sample('Narrative failed · same accessible ledger',stack(heading('Last night','The window ended at 07:00',button('Open results')),summary(),notice('Morning report unavailable','Read the retained outcomes and source links while the report remains unavailable.','warning',source='Day · Morning report')), 'Failure specimen, not an assertion that the captured 07:54 sweep had failed.'),columns=2)

draft=plate('Draft reported',row('THE-4562 · End Bound Impersonation Auth Flows','Draft PR #3818 · report retained · read during the Night audit',buttons=actions(button('Open worker','quiet'),button('Open report','quiet'),button('Open PR #3818'))),count='10',facts='Drafts remain open and unmerged; this does not prove the expected double handoff ran.')
wait=plate('Awaiting your decision',
    row('THE-4792 · Harden Bound Impersonation Session Replacement','Four questions in the recorded WAIT report · Brian’s security decision remains open.',buttons=button('Read decision','quiet'))+
    row('THE-4560','Related consolidation / design decision',buttons=button('Open worker','quiet'))+
    row('THE-4769','Reported WAIT · read the existing question',buttons=button('Open worker','quiet'))+
    row('THE-4822','Reported WAIT · read the existing question',buttons=button('Open worker','quiet')),count='4 workers')
program=plate('Program request',row('THE-5689 · Program questions','One existing questions dialog · three select questions · no double answer recorded.',buttons=actions(button('Open question','quiet'),button('Open worker','quiet'))),count='1')
sections+=section('02 · Read the work without hunting through stations',['Authored outcome groups','Exact worker / report / PR targets'],
    sample('Last night · recorded outcomes',stack(heading('Results','Audit observation · 7 Oct, before the morning sweep'),wait,draft,program),full=True),
    note='Show a direct existing target for each result. These are proposed groups; no Night-specific core parser or ninth station. The draft sample is one of the ten recorded results.',columns=1)

sections+=section('03 · Four facts, four meanings',['Lifecycle','Work outcome','Tending','Observation'],
    sample('An inactive worker with an unanswered decision',stack(heading('THE-4792','Source: existing Worker report'),facts([('Conversation','Inactive / settled'),('Work outcome','Awaiting your decision'),('Double assignment','None recorded'),('Observation','Historical report retained')]),button('Open worker','quiet')))+
    sample('An inactive worker with a draft',stack(heading('THE-4562','Source: Worker report and independently read PR state'),facts([('Conversation','Inactive / settled'),('Work outcome','Draft reported · #3818'),('Double assignment','None recorded'),('Observation','Historical draft state, not a current read')]),button('Open PR #3818','quiet')))+
    sample('Unreadable feed · known worker still opens',stack(notice('Workers feed unreadable','The retained feed exceeded the reader’s limit. This is a failed projection, not an empty roster.','warning',source='Day · Workers-feed read'),facts([('Last successful read','Not retained in the historical evidence'),('Live status / coverage','Unknown from this failed read')]),row('THE-4792','Known session retained independently of the feed',buttons=button('Open known worker','quiet'))))+
    sample('Independent state variants',stack(row('First turn starting','Initial input admitted; no completed work cycle implied.',status='starting'),row('Reported failure','Failure is an explicit source outcome.',status='failed'),row('Returned supervised result','Report receipt, with its separate source result.',status='returned'),row('Remote observation stale','Use last-observed facts; do not invent current success.',status='stale')), 'Proposed state vocabulary, not additional counts for the recorded Night.'),columns=2)

question=stack(heading('THE-4792 · Four questions for Brian','Recorded prose WAIT · not four already-persisted structured asks'),
    '<div class="night-detail"><strong>Who carries the combined fix?</strong><p>The worker recommends one owner and one PR for THE-4560, THE-4792 and THE-4819. The consolidation decision remains Brian’s.</p></div>',
    '<div class="night-detail"><strong>Security design choice</strong><p>The report presents alternatives involving the auth-session row. It explicitly requires Brian’s approval. Reading a recommendation does not approve it.</p></div>',
    actions(button('Read full report'),button('Open worker','quiet')))
structured=stack(heading('Choose the combined build owner','Proposed bounded decision record · NIGHT-06 / NIGHT-07'),
    facts([('Source','Worker · exact session + input revision'),('Affected work','THE-4560 · THE-4792 · THE-4819'),('Decision owner','Brian; double only within the existing mandate'),('Answer state','Unanswered · no option preselected')]),
    '<p class="caption">Recommendation and full evidence remain available separately from the short question.</p>',
    actions(button('Review question'),button('Open source','quiet')))
sections+=section('04 · Questions keep their author and authority',['Reported WAIT','Proposed structured decision','Stale input'],
    sample('Historical report · read before answering',question)+sample('Proposed answerable record',structured)+
    sample('Human-required approval stays held',notice('Brian’s security decision','The existing double cannot answer a human-only confirmation, permission or secret case.','warning',button('Open source question','quiet'),'Workers'))+
    sample('Changed input · no replay',stack(notice('The question changed','Review the latest question before submitting an answer. Your draft is retained.','warning',button('Review latest','quiet'),'Workers'),field('Unsent answer','Keep independent specifications; choose one build owner.',multiline=True)), 'A proposed guard for structured decisions. Do not generalize it into the existing unguarded Goals action.'),columns=2)

flow='<div class="night-flow">'+''.join('<div class="night-step"><small>'+str(i+1)+'</small><strong>'+esc(title)+'</strong><p>'+esc(text)+'</p></div>' for i,(title,text) in enumerate([
    ('Specifications','Fable medium · one worker per specification.'),('Independent assessment','Fable medium · readiness is a Worker result, not Brian’s answer.'),('Brian’s double','Existing impersonation identity, scoped mandate and issuer-reviewed user authority.'),('Admitted build','Opus medium on Claude Code, linked to the attributable authorized decision.')]))+'</div>'
sections+=section('05 · The existing double decides as Brian',['NIGHT-12 integration','Assessment ≠ user decision'],
    sample('Proposed required Night handoff',stack(flow,'<p class="caption">Retain the window, task, assessment, claim/grant, first-person reply, admitted builder and result references.</p>'),full=True)+
    sample('Valid scoped BUILD or HOLD',stack(facts([('Actor','Brian’s assigned double'),('Scope','The one Worker and its current input'),('Decision','BUILD or HOLD under the standing mandate'),('Receipt','Issuer review and attributed reply retained')]),'<p class="caption">The double’s model is configuration. It does not define a new reviewer or confer authority.</p>'))+
    sample('Recorded Night · expected handoff unproven',notice('No attributable double decision recorded','Ten draft outputs exist, but no double refs, claims or grants were recorded. The desired handoff was not established.','warning',source='Day · Retained Night evidence'))+
    sample('Separate refusal paths',facts([('Model compliance refusal','Requested fallback: GPT 6.1 Sol xhigh on Pi'),('Authorization denial','Held; never bypass with another model'),('MCP transport unavailable','Scoped CLI route must preserve actor and action'),('Provider network failure','Diagnostic evidence; not a model refusal')]), 'Requested NIGHT configuration; no fallback or live action runs in this specimen.'),columns=2)

trace=stack(heading('Double opportunities','Proposed bounded dispatch receipts · NIGHT-05'),
    row('1 · Source observation','Rest / dialog signal and freshness age',status='observed'),
    row('2 · Eligibility and claim','Reason, claim/epoch identity, duplicate or expired input',status='held'),
    row('3 · Assignment and authority','Double identity, grant result and issuer review',status='not admitted'),
    row('4 · Reply and build','Exact send result, settlement and admitted builder reference',status='not sent'))
sections+=section('06 · Zero is explained, uncertainty stays visible',['Double dispatch trace','Feed failure','Bounded retention'],
    sample('Historical zero · known facts and missing cause',stack(heading('0 doubles assigned','No claims, double refs or grants were retained'),notice('Feed failure path demonstrated','The oversized feed is a supported shared explanation. The exact reason at every historical dispatch tick was not retained.','warning',source='Day · Double audit'),button('Inspect evidence','quiet')))+
    sample('Proposed per-opportunity detail',trace,'A diagnostic example, not a reconstructed historical trace. Keep full briefs, credentials and transcripts out of the bounded index.'),columns=2)

sections+=section('07 · Evidence has a named source and limit',['Report claims','Independent reads','Startup / transport phases'],
    sample('Draft and test evidence',stack(facts([('PR #3818 state','Independently read: open, draft, unmerged, no auto-merge'),('Tests','Worker-reported; not rerun by the Night audit'),('UI / Supabase proof','Reported browser and local Supabase gaps'),('Current state','Requires a fresh read; retained audit is historical')]),button('Open source report','quiet')))+
    sample('MCP and provider failures are distinct',stack(row('Tend MCP · historical disconnect','Original stderr / exit cause not retained.',status='unknown',leading=icon('terminal')),row('Tend MCP · later exact-command probe','Initialize/list succeeded · 60 tools · exit 0',status='observed'),row('Provider API · connection refused','Three children; destination not recovered.',status='failed'),'<p class="caption">Later remote connectivity loss is a separate observation. One Pi child reported after an early rest notice; “all children died” is unsupported.</p>'))+
    sample('Approval write rejected safely · proposed',stack(notice('Question could not be saved','The generated question exceeds 2,000 characters. Existing asks remain readable; full review detail stays separate.','error',source='Workers · Ask validation'),actions(button('Review full detail','quiet'),button('Keep draft','quiet'))), 'NIGHT-10 acceptance specimen; it does not claim the current store already rejects every invalid write.')+
    sample('Coupled work and dependency preparation',stack(row('Combined build ownership','THE-4560 / THE-4792 / THE-4819 · unresolved grouping contract',status='needs triage'),row('Source dependency publication','Declared bytes, provenance and clean-host proof · contract pending',status='needs triage')), 'NIGHT-07 and NIGHT-11 remain triage decisions. No implicit build grouping or repeated SCP workaround becomes the product.'),columns=2)

notice_compose=stack('<div class="inline night-companion" style="align-items:flex-end"><div class="night-tray">'+
    '<small>Day · Last night</small><h3>Results are available</h3><p class="caption">10 drafts · 4 workers awaiting decisions · 1 program request</p>'+actions(button('Open'),button('Clear','quiet'))+
    '<div class="composer"><small>Today assistant</small><textarea aria-label="Unsent message to Today assistant">Keep the auth work in scope.</textarea><div class="composer-foot">'+button('Send','primary','arrow-up')+'</div></div></div>'+avatar(32)+button('Minimize','ghost','minimize2')+'</div>',
    '<p class="caption">Notice above the fixed input anchor; same draft, recipient and focus. No model call to open results.</p>')
phone=stack(heading('Last night','7 Oct · ended 07:00'),summary(),button('Open results',size='touch'),
    row('Morning report','Due 08:00; ledger available now.'),
    row('THE-4792 · Awaiting your decision','Inactive conversation · four questions in the retained report',buttons=button('Read decision','quiet',size='touch')),
    row('THE-4562 · Draft reported','#3818 · open, unmerged in the retained audit',buttons=button('Open PR #3818','quiet',size='touch')))
sections+=section('08 · Small notice, readable phone results',['Local Tendy tray','Minimized presence','Phone ledger'],
    sample('Results notice while composing',notice_compose,full=True)+
    sample('Minimized · no automatic resurrection',stack(actions(button('Restore Tendy · current notice','quiet','leaf')),row('Last night results','The source remains openable without restoring Tendy.',buttons=button('Open results','quiet'))), 'The notice changes no tending rule or assignment. Clear dismisses the local announcement; source decisions remain unanswered.')+
    sample('Phone · outcomes first','<div class="phone">'+phone+'</div>', 'Readable reflow; full accessible labels and separately usable controls. This is a visual specimen, not physical-device proof.'),columns=2)

paths=['backlog/night-reliability/spec.md','backlog/night-reliability/ui-walkthrough.md']+[
    'backlog/night-reliability/issues/'+name for name in [
    '04-bound-worker-feed-and-show-read-failure.md','05-explain-double-dispatch-per-opportunity.md',
    '06-make-wait-decisions-visible-and-structured.md','08-open-last-night-results-before-morning-report.md',
    '09-separate-inactive-from-completed-work.md','12-require-double-build-decision.md']]
metadata=[write_board('21-night-results.html','Last night · results, decisions and doubles',
    'Proposed NIGHT-aware authored Day/Workers composition from main '+PIN[:9]+'. Recorded outcomes and historical evidence are labelled separately from new UI and diagnostic acceptance states. Application code is unchanged.',
    sections,hue='sage',public_names=['Last night','NIGHT','Double','Day Reviews','Worker outcome','Feed freshness'],
    source_paths=['git:'+PIN+':'+p for p in paths]+['backlog/tendy-companion/night-integration-2026-10-07.md'])]
(ROOT/'night-board.json').write_text(json.dumps(metadata,indent=2)+'\n')
print('Authored one proposed NIGHT-aware design board.')
