import React, {useEffect,useState} from 'react';
import {SubagentCard,SubagentDeck,ToolStrip} from '../../../packages/kit/src/index';
import {TailLoader} from '../../../packages/renderer/src/sessions/Transcript';
import {TendViewProvider,Press,Intake,IntakeField,IntakeInput} from '../../../packages/kit/src/index';
import profileSelection from '../../../examples/contexts/brian/contexts/workers/profile/selection.json';
import Workers from '../../../examples/contexts/brian/contexts/workers/tend.view';
import TeamPrs from '../../../examples/contexts/brian/contexts/prs/team.view';
import {drawOf} from '../../../examples/contexts/brian/contexts/prs/testing/board';
import Prs from '../../../examples/contexts/brian/contexts/prs/tend.view';
import Shells from '../../../examples/contexts/brian/contexts/shells/tend.view';
import Tunnels from '../../../examples/contexts/brian/contexts/tunnels/tend.view';
import Profile from '../../../examples/contexts/brian/contexts/profile/tend.view';
const now=Date.UTC(2026,8,13,20,0);
const no=()=>{};const dispatch=async()=>{throw new Error('Reference fixture: actions are not connected');};
const stage={key:null,open:no,close:no,openSession:no};
const session=(id:string,name:string,status='idle',alive=true)=>({id,displayName:name,alive,machine:'local',terminal:'zellij',mail:{revision:0,count:0},card:{context:null,agent:null},conversation:{program:'pi',status,revision:1,epoch:1,pendingRequests:0},createdAt:new Date(now-14*60000).toISOString()});
const workers=[session('example-w1','Review the navigation focus states','running'),session('example-w2','Document the authored view API','idle'),session('example-w3','Check the dark-theme text pairs','idle',false)].map(s=>({...s,machine:profileSelection.mode==='work'?'example-devbox':'local'}));
const workerDraw={summary:{live:2,resting:1,returned:0,pending:0,failed:0,departed:0,archived:0,migratedConversations:0},groups:workers.map((s,i)=>({head:{kind:'frontline',sessionId:s.id,slot:'example-slot-'+i,goal:s.displayName},members:[{slot:'example-slot-'+i,sessionId:s.id,role:'frontline',depth:0,status:i===2?'resting':'running',goal:s.displayName}]})),workers:workers.map((s,i)=>({slot:'example-slot-'+i,workerId:'example-slot-'+i,sessionId:s.id,role:'frontline',origin:{kind:'user'},supervisor:null,root:'example-slot-'+i,depth:0,goal:s.displayName,state:i===2?'resting':'running',createdAt:s.createdAt,workspace:{mode:'isolated',cwd:'/example/tend',repository:'tend',branch:i===0?'example/focus':'example/docs'}})),ungrouped:[],cleanupFailures:[],files:{},reveal:{}};
const props=(draw:any,sessions:any[]=[])=>({draw,sessions,frame:null,dispatch,stage});
const contexts=[
{id:'workers',name:'Workers',note:'Actual Workers region view, with three invented sessions and a fixture matching the repository-selected profile. Names and work are examples.',node:<Workers {...props(workerDraw,workers)}/>},
{id:'prs',name:'Pull Requests',note:'Actual personal-profile PR view. PR numbers, titles, checks and links are invented fixture data, not live GitHub state.',node:<Prs {...props({kind:'solo',repository:'brianjmeier/tend',profile:{id:'personal',label:'Personal'},workers:{workers:[]},prs:[{number:101,title:'Make keyboard focus visible in authored views',url:'https://example.com/pr/101',author:'example-user',state:'OPEN',isDraft:false,headRefName:'example/focus',baseRefName:'main',checks:{state:'passing',failing:[]}},{number:102,title:'Clarify session ownership in documentation',url:'https://example.com/pr/102',author:'example-user',state:'OPEN',isDraft:false,headRefName:'example/docs',baseRefName:'main',checks:{state:'failing',failing:[]}},{number:103,title:'Keep draft recovery visible after a refused save',url:'https://example.com/pr/103',author:'example-user',state:'OPEN',isDraft:false,headRefName:'example/recovery',baseRefName:'main',checks:{state:'pending',failing:[]}}]})}/>},
{id:'prs-lanes',name:'PR lanes',note:'Current team PR view: invented review, answer, working and ready-to-land examples. This is an authored workflow, not a Tend requirement.',node:<TeamPrs {...props(drawOf({now:new Date(now).toISOString(),me:'example-user',repository:'example/tend',prs:[{number:201,title:'Clarify keyboard focus',requestedReviewers:['example-user']},{number:202,title:'Preserve the draft on retry',author:'example-user',remembered:{fix:{state:'question',question:'Keep the existing draft when retrying?'}}},{number:203,title:'Separate reading and action states',author:'example-user',ci:'failing',remembered:{fix:{state:'running',sessionId:'example-lane'}}},{number:204,title:'Document the authored view contract',author:'example-user',isApproved:true}]}))}/>},
{id:'shells',name:'Shells',note:'Actual Shells region view with invented live and resting sessions. No terminal is launched.',node:<Shells {...props(null,[session('example-s1','Inspect component fixtures'),session('example-s2','Run the documentation checks'),session('example-s3','Earlier exploration','idle',false)])}/>},
{id:'tunnels',name:'Tunnels',note:'Actual Tunnels region view with invented forwarded ports and one illustrative refused request. No network tunnels are opened.',node:<Tunnels {...props({tunnels:[{port:3000,pid:1001},{port:5173,pid:1002}],outcomes:[{request:'open 80',result:'refused',message:'Example refusal: choose a port between 1024 and 65535.',at:new Date(now).toISOString()}],remote:{kind:'polling'},checkedAt:new Date(now).toISOString()})}/>},
{id:'profile',name:'Profile',note:'Actual Profile form with the personal Tend profile already confirmed. The disabled Apply state is intentional fixture data.',node:<Profile {...props({selection:{mode:'personal',personalRepository:'tend'},appliedSelection:{mode:'personal',personalRepository:'tend'},workAccess:{kind:'available'}})}/>},
{id:'action-sample',name:'Shared action example',note:'Supplementary author-composed kit example, not an existing context toolbar. Included to compare P1 accent foreground and P3 unavailable-action guidance explicitly.',node:<div className="flex items-start gap-6 p-4"><div className="flex flex-col gap-3"><div className="text-pane-title font-semibold">Example draft</div><div className="text-prose">The author chooses these actions and their meaning.</div><Press kind="accent">Save example</Press></div><Intake title="Example intake" submitLabel="Create example" canSubmit={false} onSubmit={no} onCancel={no}><IntakeField label="Title"><IntakeInput value="" placeholder="Name the example" onInput={no}/></IntakeField></Intake></div>}
];

export function DesignAdoptionFixture() {
 const [appearance,setAppearance]=useState('light');
 const [width,setWidth]=useState(800);
 const [selected,setSelected]=useState('workers');
 const [count,setCount]=useState(1);
 const [open,setOpen]=useState(true);
 useEffect(()=>{document.documentElement.dataset.appearance=appearance},[appearance]);
 const sample=contexts.find(x=>x.id===selected)!;
 return <main className="min-h-screen bg-paper p-5 text-ink">
  <h1 className="text-pane-title">Design adoption QA · examples only</h1>
  <p className="my-3 text-meta text-muted">Invented data in actual authored views. Tend does not define these workflows. External actions are disconnected.</p>
  <nav className="mb-4 flex flex-wrap gap-2">
   {['light','dark'].map(x=><Press key={x} size="comfortable" onClick={()=>setAppearance(x)}>{x}</Press>)}
   {[800,420,300].map(x=><Press key={x} size="comfortable" onClick={()=>setWidth(x)}>{x}px pane</Press>)}
   {contexts.map(x=><Press key={x.id} size="comfortable" onClick={()=>setSelected(x.id)}>{x.name}</Press>)}
  </nav>
  <section style={{width,maxWidth:'100%'}} className="rounded-card border border-line bg-surface" data-qa-context="">
   <TendViewProvider runtime={{context:{id:sample.id,title:sample.name,sessions:[],draw:null,frame:null,view:null,updatedRevision:0,pendingVersion:null} as any,titleId:sample.id+'-title',applyContextConfiguration:async()=>{},now}}>{sample.node}</TendViewProvider>
  </section>
  <section style={{width,maxWidth:'100%'}} className="mt-6" data-qa-workers="">
   <div className="mb-2 flex gap-2">{[0,1,3,6].map(x=><Press key={x} size="comfortable" onClick={()=>setCount(x)}>{x} subworkers</Press>)}</div>
   {count===0?null:<SubagentDeck count={count} open={open} onToggle={()=>setOpen(!open)}>{Array.from({length:count},(_,i)=><SubagentCard key={i} name="Harden delegation lifecycle and preserve titles" state="returned" word="returned" age="2d" chips={['Kimi K3 US Modal','high']} />)}</SubagentDeck>}
   <TailLoader word="working" />
   <div className="mt-2 rounded-card border border-line bg-surface p-3 text-meta text-muted">Composer position reference</div>
  </section>
  <ToolStrip active="smart" />
 </main>
}
