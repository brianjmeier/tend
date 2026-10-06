import React,{useState,useRef,useEffect} from 'react';
import {ArrowUpRight,Search,X,Beaker} from 'lucide-react';
import {TendSidebar,TendHeader} from './Chrome.jsx';
import {Home,getReviewCount} from './Home.jsx';
import {Workspace} from './Workspace.jsx';
import {Dialogs} from './Dialogs.jsx';
import {initialGoals,initialEvents,initialLater,initialSettings,initialActivities,createDocuments} from './data.js';
const names={transcript:'Pre Planning',planning:'Plan together',proposal:'Review proposal',catchup:'Catch up',wrapup:'Wrap up'};
export function App(){
 const [tab,setTab]=useState('plan');
 const [workspace,setWorkspace]=useState(null);
 const [documents,setDocuments]=useState(createDocuments);
 const [goals,setGoals]=useState(initialGoals);
 const [events,setEvents]=useState(initialEvents);
 const [later,setLater]=useState(initialLater);
 const [settings,setSettings]=useState(initialSettings);
 const [awayWindow,setAwayWindow]=useState(null);
 const [nightSelection,setNightSelection]=useState([]);
 const [activities,setActivities]=useState(initialActivities);
 const [dialog,setDialog]=useState(null);
 const [notice,setNotice]=useState('');
 const [collapsed,setCollapsed]=useState(false);
 const [searching,setSearching]=useState(false);
 const [query,setQuery]=useState('');
 const noticeTimer=useRef(null);
 const searchInput=useRef(null);
 const searchPanel=useRef(null);
 const searchPreviousFocus=useRef(null);
 const announce=(text)=>{setNotice(text);clearTimeout(noticeTimer.current);noticeTimer.current=setTimeout(()=>setNotice(''),5500);};
 useEffect(()=>()=>clearTimeout(noticeTimer.current),[]);
 useEffect(()=>{if(!searching)return;searchPreviousFocus.current=document.activeElement;searchInput.current?.focus();return()=>{if(searchPreviousFocus.current?.isConnected)searchPreviousFocus.current.focus();};},[searching]);
 useEffect(()=>{const key=e=>{if((e.metaKey||e.ctrlKey)&&e.key==='k'){e.preventDefault();setSearching(s=>!s);}if(e.key==='Escape')setSearching(false);};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[]);
 function openWorkspace(kind){if(!documents[kind])return;setDialog(null);setSearching(false);setWorkspace(kind);}
 function openDialog(kind,item){setDialog({kind,item:item??(kind==='away'?awayWindow:kind==='night'?{selected:nightSelection}:undefined)});}
 function changeDoc(next){setDocuments(current=>({...current,[next.kind]:next}));setActivities(current=>current.map(a=>a.kind===next.kind?{...a,state:next.status,detail:next.background?'Waiting for source · background continuation chosen':next.status==='ready'?'Ready to discuss · reopen the board':next.status==='waiting'?'Waiting for source · reopen the review':`Review ${next.status} · open for details`}:a));}
 function save(kind,payload){if(kind==='night-discuss'){setNightSelection(payload.selected||[]);const selected=later.filter(x=>payload.selected.includes(x.id));setDocuments(all=>({...all,wrapup:{...all.wrapup,items:[...all.wrapup.items.filter(x=>x.id!=='overnight-candidates'),{id:'overnight-candidates',type:'table',title:'Overnight candidates · your selection',columns:['Work','Source'],rows:selected.map(x=>[x.title,x.source||'Later']),tone:'neutral'}],revision:all.wrapup.revision+1}}));openWorkspace('wrapup');return;}if(kind==='edit-event'){setDialog({kind:'plan',item:payload});return;}const id=()=>`${kind}-${Date.now()}`;
  if(kind==='plan'){setEvents(e=>(payload.id?e.map(x=>x.id===payload.id?{...x,title:payload.title,start:payload.start,end:payload.end}:x):[...e,{id:id(),title:payload.title,start:payload.start,end:payload.end,type:'focus',detail:goals.find(g=>g.id===payload.goalId)?.title||'Planned by you'}]).sort((a,b)=>a.start.localeCompare(b.start)));announce(payload.id?'Time updated in your prototype plan.':'Added to your prototype plan.');}
  else if(kind==='goal'){setGoals(g=>payload.id?g.map(x=>x.id===payload.id?{...x,...payload}:x):[...g,{...payload,id:id()}]);announce('Goal saved.');}
  else if(kind==='later'){setLater(l=>payload.id?l.map(x=>x.id===payload.id?{...x,...payload}:x):[...l,{...payload,id:id(),source:'Added by you'}]);announce('Saved to Later.');}
  else if(kind==='settings'){setSettings(payload);announce('Prototype settings saved.');}
  else if(kind==='away'){setAwayWindow(payload);setActivities(a=>[{id:id(),title:'Away mode preview',detail:`${payload.scope||'Selected scope'} · ${payload.until||'until you return'}`,state:'ready',kind:'catchup'},...a]);announce('Away mode preview saved. No agent permissions changed.');}
  else if(kind==='night'){setNightSelection(payload.selected||[]);setActivities(a=>[{id:id(),title:'Night plan preview',detail:`${payload.selected?.length||0} items selected · no work started`,state:'ready',kind:'wrapup'},...a]);announce('Night plan saved as a prototype draft.');}
  else if(kind==='proposal'){if(payload.destination==='plan'){setDialog({kind:'plan',item:{title:payload.title}});return;}setLater(l=>[...l,{id:id(),title:payload.title,source:'From your review'}]);announce('Added to Later in this prototype.');}
  else if(kind==='event'&&payload.action==='hide'){setEvents(e=>e.filter(x=>x.id!==payload.id));announce('Hidden from this prototype plan. Your calendar was not changed.');}
  setDialog(null);
 }
 function trapSearch(event){if(event.key!=='Tab')return;const nodes=[...searchPanel.current.querySelectorAll('button,input')].filter(n=>!n.disabled);const first=nodes[0],last=nodes.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}
 const visibleEvents=settings.calendar==='Hidden'?events.filter(x=>x.type==='focus'):events;
 const searchable=[...Object.entries(names).map(([kind,title])=>({title,run:()=>openWorkspace(kind)})),{title:'Plan time',run:()=>openDialog('plan')},{title:'Day settings',run:()=>openDialog('settings')},{title:'Add goal',run:()=>openDialog('goal')},{title:'Set away',run:()=>openDialog('away')}].filter(x=>x.title.toLowerCase().includes(query.toLowerCase()));
 return <div className={`app-shell ${collapsed?'sidebar-collapsed':''}`}>
  <TendSidebar collapsed={collapsed} onCollapse={setCollapsed} onHome={()=>{setWorkspace(null);setTab('plan');}} onOpenWorkspace={openWorkspace} onOpenDialog={openDialog} onOutside={label=>announce(`${label} is outside this Day prototype.`)}/>
  <div className="main-shell">
   <TendHeader transcriptTitle={documents.transcript.title} workspace={workspace} workspaceTitle={workspace?documents[workspace].title:'Day'} tab={tab} onTab={next=>{setWorkspace(null);setTab(next);}} onHome={()=>{setWorkspace(null);setTab('plan');}} onOpenDialog={openDialog} onSearch={()=>setSearching(true)} awayWindow={awayWindow} reviewCount={getReviewCount(visibleEvents,activities)} onOpenWorkspace={openWorkspace} onOutside={label=>announce(`${label} is outside this Day prototype.`)}/>
   <div className={`prototype-notice${workspace?' prototype-notice-session':''}`}><Beaker size={13}/><span>Interactive prototype · sample content and simulated agent</span><span className="prototype-notice-detail">No live calendar or external changes</span></div>
   <main className={workspace?'main-workspace':'main-home'}>{workspace?<Workspace key={workspace} doc={documents[workspace]} onChange={changeDoc} onBack={()=>setWorkspace(null)} onOpenDialog={openDialog}/>:<Home onToggleLater={id=>setLater(items=>items.map(x=>x.id===id?{...x,completed:!x.completed}:x))} tab={tab} goals={goals} events={visibleEvents} later={later} settings={settings} activities={activities} onOpenWorkspace={openWorkspace} onOpenDialog={openDialog} onSelectEvent={item=>openDialog('event',item)} onTabChange={setTab}/>}</main>
  </div>
  <Dialogs dialog={dialog} onClose={()=>setDialog(null)} onSave={save} goals={goals} events={events} later={later} settings={settings} onOpenWorkspace={openWorkspace}/>
  {notice&&<div className="toast" role="status"><span>{notice}</span><button className="icon-button" aria-label="Dismiss notification" onClick={()=>setNotice('')}><X size={15}/></button></div>}
  {searching&&<div className="search-backdrop" onClick={()=>setSearching(false)}><section ref={searchPanel} onKeyDown={trapSearch} className="search-panel" role="dialog" aria-modal="true" aria-label="Search Day" onClick={e=>e.stopPropagation()}><div className="search-input"><Search size={20}/><input ref={searchInput} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find a task or action…" aria-label="Search actions"/><button className="icon-button" aria-label="Close search" onClick={()=>setSearching(false)}><X size={18}/></button></div><div className="search-results">{searchable.map(x=><button key={x.title} onClick={()=>{setSearching(false);x.run();}}><span>{x.title}</span><ArrowUpRight size={16}/></button>)}{!searchable.length&&<p className="muted">No matching actions.</p>}</div></section></div>}
 </div>;
}
