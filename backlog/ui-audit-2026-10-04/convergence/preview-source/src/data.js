export const initialGoals = [
 {id:'g1',title:'Get the RLS Documents PRs merged',purpose:'Unblock a single upload and download path.',repository:'theo'},
 {id:'g2',title:'Finish the prototype harness',purpose:'Make preview workflows available to the team.',repository:'theo'},
 {id:'g3',title:'Start Connectors Facade',purpose:'Agree the first slice using the design system.',repository:'theo'},
];
export const initialEvents = [
 {id:'lunch',title:'Lunch',start:'13:00',end:'14:00',type:'personal',detail:'Personal time · no meeting recording'},
 {id:'pre',title:'Pre Planning',start:'14:00',end:'14:45',type:'meeting',detail:'Meeting · recording matched',recording:true},
 {id:'sprint',title:'Sprint Planning',start:'15:00',end:'15:50',type:'meeting',detail:'Team meeting'},
 {id:'sync',title:'Tiago / Brian sync',start:'15:45',end:'16:30',type:'meeting',detail:'Weekly sync'},
 {id:'focus',title:'Focus time',start:'16:30',end:'17:00',type:'focus',detail:'Time protected for your work'},
 {id:'ooo',title:'Out of office',start:'17:30',end:'19:00',type:'personal',detail:'Personal time'},
];
export const initialLater = [{id:'l1',title:'Review Part V tickets',source:'From Pre Planning'},{id:'l2',title:'Plan the first Connectors slice',source:'Your goal'},{id:'l3',title:'Review the on-call handoff',source:'Saved for later'}];
export const initialSettings = {timezone:'America/Argentina/Buenos_Aires',workStart:'09:00',workEnd:'17:00',wrapTime:'16:00',calendar:'Work calendar',transcriptMode:'manual',background:false};
export const initialActivities = [
 {id:'a1',title:'Pre Planning review',detail:'Recording ready · open it to review together',state:'ready',kind:'transcript'},
 {id:'a2',title:'Plan the rest of today',detail:'Compare priorities and available time',state:'ready',kind:'planning'},
 {id:'a3',title:'Connector request follow-up',detail:'A proposed next step, waiting for your call',state:'waiting',kind:'proposal'},
 {id:'a4',title:'While you were away',detail:'Review a decision with its evidence',state:'waiting',kind:'catchup'},
 {id:'a5',title:'Wrap up today',detail:'Work through what carries into tomorrow',state:'ready',kind:'wrapup'},
];
const note=(id,title,text,tone='neutral',source)=>({id,type:'note',title,text,tone,source});
const table=(id,title,columns,rows)=>({id,type:'table',title,columns,rows,tone:'neutral'});
const flow=(id,title,nodes)=>({id,type:'flow',title,nodes,tone:'neutral'});
const message=(text,focusId)=>({id:'intro',role:'assistant',text,focusId});
function doc(kind,title,subtitle,question,questionDetail,items,messages,source){return {session:{displayName:'Day assistant',provider:'Pi',model:'Kimi K3',effort:'high'},id:kind,kind,title,subtitle,status:'ready',question,questionDetail,items,messages,selectedId:items[0]?.id??null,source,revision:1};}
export function createDocuments(){return {
 transcript:doc('transcript','Pre Planning — working notes','5 Oct · 14:00–14:45 · Fireflies','What should we investigate first?','The notification gap is clear. Ownership still needs checking.',[
 note('finding','Unblock connector requests','Members can request connectors, but notifications may not reach the right owner. We need to verify where the handoff stops.','accent','12:48'),
 flow('request-flow','Request flow · working hypothesis',['Request a connector','Notify workspace owner','Owner follows up']),
 table('questions','Open questions',['Question','Evidence to inspect','Next check'],[['Who owns these requests?','Notification handoff is unclear','Check workspace ownership'],['Processing-unit dependency?','Mentioned in the meeting','Inspect the delivery path']]),
 note('idea','Related idea','A workspace-level recipient could make ownership explicit. Discuss before turning this into a task.','amber'),
 note('next','Next step · hypothesis','Confirm the owner and dependency before proposing a fix.','green'),
 ],[message('I mapped a possible dependency here. It is a hypothesis until we check the owner. Select something on the board and we can work through it.','finding')],{title:'Pre Planning',date:'Monday, 5 October 2026',time:'14:00–14:45',provider:'Fireflies · sample recording',excerpts:{'12:48':'Sample transcript excerpt: A connector request needs a clear recipient. We still need to check which owner receives it.', '21:06':'Sample transcript excerpt: The notification path may depend on a processing unit. Confirm that dependency before proposing a fix.'}}),
 planning:doc('planning','Make room for the right work','Monday, 5 October · afternoon plan','What deserves the focus block?','We have 30 minutes after the meetings. Let’s choose deliberately.',[
 table('priorities','Work in view',['Work','Why now','Needs'],[['RLS Documents','Unblocks the OneDrive path','A focused review'],['Connectors Facade','Agree the first slice','A short planning session'],['On-call handoff','This week’s responsibility','Check recent incidents']]),
 note('constraint','The calendar constraint','Sprint Planning and the Tiago sync overlap by five minutes. There is a protected focus block from 16:30 to 17:00.','amber'),
 note('candidate','A possible cut','Use the focus block for the RLS review, then decide what can move tomorrow. This is still a draft.','accent'),
 ],[message('I put the competing priorities beside the time we actually have. What would you like to protect?','priorities')],{title:'Today’s plan',date:'Monday, 5 October 2026',time:'14:55',provider:'Calendar + your goals · sample data'}),
 proposal:doc('proposal','Connector notifications — your call','Proposed follow-up · from Pre Planning','Is this ready to become a ticket?','We can sharpen the scope together before anything is filed.',[
 note('problem','The problem to solve','A connector request should reach someone who can act on it. We have not confirmed how recipient ownership works.','accent'),
 table('choices','Two ways forward',['Approach','Benefit','Open question'],[['Investigate ownership first','Smaller, grounded next step','Where is ownership stored?'],['Build a notification path','Moves toward the desired outcome','Could duplicate an existing path']]),
 note('draft','Draft scope','Trace one request from creation to notification. Identify the missing handoff and propose the smallest fix.','green'),
 ],[message('I would investigate the handoff first. The board explains why; tell me what is missing or change the scope.','choices')],{title:'Pre Planning follow-up',date:'Monday, 5 October 2026',time:'14:00–14:45',provider:'Draft only · nothing filed'}),
 catchup:doc('catchup','While you were away','A decision to review · sample activity','Does this decision stand?','The agent kept the change local and left the broader question for you.',[
 note('decision','A local retry guard','The worker chose a bounded retry for a transient failure, without changing the external contract.','accent'),
 flow('impact','Scope of the decision',['Transient failure','One bounded retry','Existing error path']),
 table('evidence','What to check',['Claim','Evidence','Confidence'],[['Scope stays local','Only the retry path changes','Needs review'],['Failure still surfaces','Existing terminal error remains','Needs verification']]),
 note('uncertain','What remains unresolved','Whether the retry limit is right for every caller. We can ask the worker before accepting the decision.','amber'),
 ],[message('Here is the decision and its scope. We can keep it, revisit it, or ask for more evidence. Nothing in this prototype is sent to the worker.','decision')],{title:'Away activity',date:'Monday, 5 October 2026',time:'14:00–14:45',provider:'Simulated worker decision'}),
 wrapup:doc('wrapup','Close today with a clear tomorrow','Monday, 5 October · draft wrap-up','What should carry into tomorrow?','Let’s separate unfinished commitments from ideas that can wait.',[
 table('remaining','Still in view',['Work','Where it stands','Possible next move'],[['RLS Documents','Review still needed','Protect tomorrow morning'],['Connectors Facade','First slice not agreed','Keep in Later'],['On-call handoff','Coverage to confirm','Discuss tonight’s scope']]),
 note('tomorrow','A draft for tomorrow','Start with one meaningful outcome. The board can change as we talk through what today actually produced.','accent'),
 ],[message('I brought forward the unfinished work. What changed today that should alter this picture?','remaining')],{title:'Today’s work',date:'Monday, 5 October 2026',time:'Draft',provider:'Sample plan · no report published'}),
};}
