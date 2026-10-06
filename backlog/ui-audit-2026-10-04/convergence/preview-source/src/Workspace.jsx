import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Check, ChevronRight, CircleHelp, Clock3, FileText,
  Hand, Map as MapIcon, Maximize2, MessageSquare, MoreHorizontal, MousePointer2,
  Pause, Play, RotateCcw, Scan, ZoomIn, ZoomOut,
} from 'lucide-react';
import { SessionHeader } from '../../../../../packages/kit/src/panes';
import { Composer, Prose, UserTurn } from '../../../../../packages/kit/src/chat';
import { Icon } from '../../../../../packages/kit/src/icons';
import { Press } from '../../../../../packages/kit/src/primitives';
import './workspace.css';
import { useScreen } from '../../../../../packages/kit/src/screen';
import { makeSimulatedReply } from './simulation.js';

function patchItem(doc, itemId, patch) {
  return { ...doc, items: (doc.items || []).map((item) => item.id === itemId ? { ...item, ...patch } : item) };
}

function MessageFocus({ message, items, onSelect }) {
  if (!message.focusId) return null;
  const item = items.find((candidate) => candidate.id === message.focusId);
  return <Press kind="ghost" size="sm" icon="shapes" onClick={() => onSelect(message.focusId)}>{`On board · ${item?.title || 'selected object'}`}</Press>;
}

function TextContent({ item, editing, onPatch }) {
  if (editing) return <div className="workspace-edit-fields"><textarea aria-label="Object content" value={item.text || ''} onChange={(event) => onPatch({ text: event.target.value })} rows={4} /></div>;
  return <>{item.text && <p className="workspace-item-copy">{item.text}</p>}</>;
}

function BoardObject({ item, index, selected, comments, editing, onSelect, onPatch, onEdit, onComment, onSource }) {
  const cls = `workspace-board-object workspace-object-${item.type || 'note'} tone-${item.tone || 'neutral'}${selected ? ' is-selected' : ''}`;
  return (
    <article id={`board-item-${item.id}`} className={cls} style={{ '--object-order': index }} role="group" aria-label={item.title} tabIndex={0} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(item.id); } }} onClick={() => onSelect(item.id)}>
      {selected && <div className="workspace-selection-outline" aria-hidden="true"><i /><i /><i /><i /></div>}
      <div className="workspace-object-topline">
        <span className="workspace-object-kind">{item.type === 'table' ? 'Table' : item.type === 'flow' ? 'Flow' : item.source || 'Note'}</span>
        <button className="workspace-object-menu" aria-label={`Edit ${item.title}`} onClick={(event) => { event.stopPropagation(); onEdit(); }}><MoreHorizontal size={17} /></button>
      </div>
      {editing ? <input className="workspace-object-title-input" aria-label="Object title" value={item.title || ''} onChange={(event) => onPatch({ title: event.target.value })} /> : <h3>{item.title}</h3>}
      {item.type === 'table' && Array.isArray(item.columns) && (
        <div className="workspace-table-wrap"><table><thead><tr>{item.columns.map((column, col) => <th key={`${column}-${col}`}>{column}</th>)}</tr></thead><tbody>{(item.rows || []).map((row, rowIndex) => <tr key={rowIndex}>{item.columns.map((_, col) => <td key={col}>{editing ? <textarea aria-label={`Row ${rowIndex + 1}, column ${col + 1}`} value={row[col] || ''} onChange={(event) => { const rows = item.rows.map((r, ri) => ri === rowIndex ? r.map((cell, ci) => ci === col ? event.target.value : cell) : r); onPatch({ rows }); }} rows={2} /> : row[col]}</td>)}</tr>)}</tbody></table></div>
      )}
      {item.type === 'flow' && Array.isArray(item.nodes) && (
        <div className="workspace-flow-row">{item.nodes.map((node, nodeIndex) => <div className="workspace-flow-step-wrap" key={`${node}-${nodeIndex}`}><div className={`workspace-flow-step ${nodeIndex === 1 ? 'is-accent' : ''}`}>{editing ? <input aria-label={`Flow step ${nodeIndex + 1}`} value={node} onChange={(event) => onPatch({ nodes: item.nodes.map((value, i) => i === nodeIndex ? event.target.value : value) })} /> : node}</div>{nodeIndex < item.nodes.length - 1 && <ArrowRight className="workspace-flow-arrow" size={20} />}</div>)}</div>
      )}
      <TextContent item={item} editing={editing} onPatch={onPatch} />
      {!!comments.length && <button className="workspace-comment-marker" onClick={(event) => { event.stopPropagation(); onComment(); }}><MessageSquare size={13} /> {comments.length} {comments.length === 1 ? 'comment' : 'comments'}</button>}
      {item.source && <button className="workspace-source-pill" onClick={(event) => { event.stopPropagation(); onSource(); }}><FileText size={13} /> {item.source}</button>}
    </article>
  );
}

function StatusControl({ doc, updateDoc }) {
  const status = doc.status || 'ready';
  const begin = (next) => updateDoc({ ...doc, status: next, background: false });
  return (
    <div className="workspace-lifecycle">
      <div className="workspace-lifecycle-state">
        <span className={`workspace-state-dot state-${status}`} />
        <span>{status === 'reading' ? 'Review in progress' : status === 'waiting' ? (doc.background ? 'Waiting in background' : 'Waiting for source') : status === 'error' ? 'Needs a retry' : status === 'paused' ? 'Paused' : 'Waiting for you'}</span>
        {status === 'error' && <span className="workspace-error-hint">The sample-source simulation stopped.</span>}
      </div>
      <div className="workspace-lifecycle-actions">
        {status === 'ready' && <button className="workspace-small-action" onClick={() => begin('reading')}><Play size={14} /> Refresh review</button>}
        {status === 'reading' && <><button className="workspace-small-action" onClick={() => begin('ready')}><Check size={14} /> Mark reviewed</button><button className="workspace-small-action" onClick={() => begin('waiting')}><Clock3 size={14} /> Wait for source</button><button className="workspace-small-action" onClick={() => begin('error')}><CircleHelp size={14} /> Simulate error</button><button className="workspace-small-action" onClick={() => begin('paused')}><Pause size={14} /> Cancel</button></>}
        {status === 'waiting' && <><button className="workspace-small-action" onClick={() => begin('reading')}><Play size={14} /> Resume here</button><button className="workspace-small-action" onClick={() => begin('paused')}><Pause size={14} /> Cancel</button>{!doc.background && <button className="workspace-small-action" onClick={() => updateDoc({ ...doc, background: true })}><ArrowRight size={14} /> Continue in background</button>}</>}
        {status === 'error' && <button className="workspace-small-action" onClick={() => begin('reading')}><RotateCcw size={14} /> Retry</button>}
        {status === 'paused' && <button className="workspace-small-action" onClick={() => begin('reading')}><Play size={14} /> Resume</button>}
      </div>
    </div>
  );
}

export function Workspace({ doc, onChange, onBack, onOpenDialog }) {
  const phone = useScreen().kind === "phone";
  const [zoom, setZoom] = useState(0.9);
  const [boardVisible, setBoardVisible] = useState(true);
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState('');
  const [isComment, setIsComment] = useState(false);
  const [sending, setSending] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState(false);
  const [questionDraft, setQuestionDraft] = useState(doc.question || '');
  const [boardTool, setBoardTool] = useState('select');
  const [boardWidth, setBoardWidth] = useState(64);
  const chatEndRef = useRef(null);
  const composerRef = useRef(null);
  const questionRef = useRef(null);
  const sendTimerRef = useRef(null);
  const sendingRef = useRef(false);
  const panStartRef = useRef(null);
  const latestDocRef = useRef(doc);
  latestDocRef.current = doc;
  const messages = doc.messages || [];
  const items = doc.items || [];
  const selectedId = doc.selectedId || null;
  const selected = items.find((item) => item.id === selectedId) || null;
  const commentsByItem = useMemo(() => {
    const map = new Map();
    messages.filter((message) => message.kind === 'comment' && message.focusId).forEach((message) => map.set(message.focusId, [...(map.get(message.focusId) || []), message]));
    return map;
  }, [messages]);
  const updateDoc = (next) => onChange?.({ ...next, revision: (doc.revision || 1) + 1 });
  const focusComposer = (comment = false) => { setIsComment(comment); window.setTimeout(() => composerRef.current?.focus(), 0); };

  useEffect(() => { chatEndRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [messages.length]);
  useEffect(() => {
    if (sendTimerRef.current) window.clearTimeout(sendTimerRef.current);
    sendTimerRef.current = null;
    sendingRef.current = false;
    setSending(false);
    setDraft('');
    setIsComment(false);
    setEditingId(null);
    setQuestionDraft(doc.question || '');
    setEditingQuestion(false);
    setShowSource(false);
    setBoardTool('select');
    setZoom(0.9);
  }, [doc.id, doc.kind]);
  useEffect(() => () => { if (sendTimerRef.current) window.clearTimeout(sendTimerRef.current); }, []);

  const sendMessage = () => {
    const text = draft.trim();
    if (!text || sendingRef.current) return;
    const targetId = isComment ? (selected?.id || null) : selected?.id || null;
    const userMessage = { id: `message-${Date.now()}`, role: 'user', text, focusId: targetId, ...(isComment ? { kind: 'comment' } : {}) };
    const withUser = { ...doc, messages: [...messages, userMessage], selectedId: targetId || doc.selectedId };
    updateDoc(withUser);
    setDraft('');
    setIsComment(false);
    sendingRef.current = true;
    setSending(true);
    sendTimerRef.current = window.setTimeout(() => {
      const current = latestDocRef.current;
      const currentItem = targetId ? (current.items || []).find((item) => item.id === targetId) : null;
      const result = makeSimulatedReply(text, currentItem);
      let next = { ...current, messages: [...(current.messages || []), { id: `reply-${Date.now()}`, role: 'assistant', text: result.text, focusId: targetId }] };
      if (targetId && result.reviewNote) {
        const item = next.items.find((candidate) => candidate.id === targetId);
        if (item) next = patchItem(next, targetId, { text: item.text ? `${item.text}\n\nReview note: ${result.reviewNote}` : `Review note: ${result.reviewNote}` });
      }
      onChange?.({ ...next, revision: (current.revision || 1) + 1 });
      sendTimerRef.current = null;
      sendingRef.current = false;
      setSending(false);
    }, 520);
  };

  const fitBoard = () => setZoom(0.9);
  const source = doc.source || {};
  const addNote = () => {
    const id = `note-${Date.now()}`;
    updateDoc({ ...doc, items: [...items, { id, type: 'note', title: 'Untitled note', text: '', tone: 'neutral' }], selectedId: id });
    setEditingId(id);
  };
  const beginPan = (event) => { if (boardTool !== 'pan') return; const scroller = event.currentTarget; panStartRef.current = { x: event.clientX, y: event.clientY, left: scroller.scrollLeft, top: scroller.scrollTop }; scroller.setPointerCapture(event.pointerId); };
  const movePan = (event) => { if (!panStartRef.current) return; event.currentTarget.scrollLeft = panStartRef.current.left - (event.clientX - panStartRef.current.x); event.currentTarget.scrollTop = panStartRef.current.top - (event.clientY - panStartRef.current.y); };
  const finishPan = () => { panStartRef.current = null; };
  const resizeBoard = (event) => { const rect = event.currentTarget.parentElement.getBoundingClientRect(); setBoardWidth(Math.max(43, Math.min(74, ((event.clientX - rect.left) / rect.width) * 100))); };
  const resizeBoardKey = (event) => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); setBoardWidth((value) => Math.max(43, Math.min(74, value + (event.key === 'ArrowLeft' ? -2 : 2)))); } };

  return (
    <section className="workspace">
      <SessionHeader phone={phone} nav={phone ? {back:"Day",forward:null,onBack,onForward:()=>{}} : undefined} name={`${doc.session?.displayName || 'Day Assistant'} | ${doc.title}`} meta={`Day · dev-brian · ${doc.session?.model || ''} · ${source.title || ''}`} state="needs" word="needs you" sheetOpen={boardVisible} onBoard={()=>setBoardVisible(!boardVisible)} onMore={()=>setShowSource(!showSource)} />
      <div className={`workspace-body${boardVisible?'':' chat-only'}`} style={{ '--board-width': `${boardWidth}%` }}>
        <section className="workspace-board-column" aria-label="Review board">
          <div className="workspace-board-heading">
            <div className="workspace-title-group"><p><span>{source.date || '5 Oct'}</span><span>·</span><span>{source.time || '14:00 – 14:45'}</span><span>·</span><span>{source.provider || 'Working notes'}</span></p></div>
            <div className="workspace-toolbar" aria-label="Board tools">
              <button className={`workspace-tool-button${boardTool === 'select' ? ' is-active' : ''}`} aria-label="Select objects" title="Select objects" onClick={() => setBoardTool('select')}><MousePointer2 size={17} /></button>
              <button className={`workspace-tool-button${boardTool === 'pan' ? ' is-active' : ''}`} aria-label="Pan board" title="Pan board" onClick={() => setBoardTool('pan')}><Hand size={17} /></button>
              <button className="workspace-tool-button" aria-label="Fit board to view" title="Fit board to view" onClick={fitBoard}><Scan size={17} /></button>
              <button className="workspace-tool-button workspace-add-note" aria-label="Add note" title="Add a note" onClick={addNote}>+ Note</button>
              <button className="workspace-tool-button workspace-followup-button" aria-label="Create follow-up" title="Create a follow-up from this review" onClick={() => onOpenDialog?.('proposal', { title: selected?.title || doc.title })}>Create follow-up</button>
            </div>
          </div>
          <div className={`workspace-canvas-scroll${boardTool === 'pan' ? ' is-panning' : ''}`} onPointerDown={beginPan} onPointerMove={movePan} onPointerUp={finishPan} onPointerCancel={finishPan}><div className="workspace-canvas-scale" style={{ width: `${100 / zoom}%`, transform: `scale(${zoom})` }}>
            <div className="workspace-canvas-grid">
              {items.length ? items.map((item, index) => <BoardObject key={item.id} item={item} index={index} selected={item.id === selectedId} comments={commentsByItem.get(item.id) || []} editing={editingId === item.id} onSelect={(id) => boardTool === 'select' && updateDoc({ ...doc, selectedId: id })} onPatch={(patch) => updateDoc(patchItem(doc, item.id, patch))} onEdit={() => { setEditingId(editingId === item.id ? null : item.id); updateDoc({ ...doc, selectedId: item.id }); }} onComment={() => { updateDoc({ ...doc, selectedId: item.id }); focusComposer(true); }} onSource={() => { updateDoc({ ...doc, selectedId: item.id }); setShowSource(true); }} />) : <div className="workspace-empty"><div className="workspace-empty-icon"><MapIcon size={19} /></div><h2>Your board is open</h2><p>Add thoughts in the conversation. The board can take any shape your work needs.</p><button onClick={() => focusComposer(false)}><MessageSquare size={15} /> Start a conversation</button></div>}
            </div>
          </div></div>
          <div className="workspace-board-bottom">
            <div className="workspace-zoom-control"><button aria-label="Zoom out" onClick={() => setZoom((value) => Math.max(0.65, +(value - 0.1).toFixed(2)))}><ZoomOut size={16} /></button><span>{Math.round(zoom * 100)}%</span><button aria-label="Zoom in" onClick={() => setZoom((value) => Math.min(1.3, +(value + 0.1).toFixed(2)))}><ZoomIn size={16} /></button><i /><button aria-label="Fit board" onClick={fitBoard}><Maximize2 size={15} /></button><button aria-label="Show source" onClick={() => setShowSource((value) => !value)}><MapIcon size={16} /></button></div>
            <div className="workspace-revision">Revision {doc.revision || 1} <span>·</span> Updated just now</div>
          </div>
        </section>
        <div className="workspace-splitter" role="separator" aria-orientation="vertical" aria-label="Resize board and conversation" aria-valuenow={Math.round(boardWidth)} tabIndex={0} onKeyDown={resizeBoardKey} onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); resizeBoard(event); }} onPointerMove={(event) => { if (event.buttons) resizeBoard(event); }} />
        <aside className="workspace-conversation" aria-label="Conversation and source">
          {showSource && <div className="workspace-source-panel">
            <div className="flex items-center justify-between"><span className="text-meta font-medium">{source.title}</span><Press kind="ghost" size="sm" onClick={()=>setShowSource(false)}>Close</Press></div>
            <p className="text-meta text-muted">{source.date} · {source.time} · {source.provider}</p>
            {selected?.source && <span className="text-meta text-muted">Sample evidence · {selected.source}</span>}
            <Prose>{selected?.source && source.excerpts?.[selected.source] ? source.excerpts[selected.source] : source.detail || 'Sample source for this prototype.'}</Prose>
          </div>}
          <div className="workspace-chat-stream">
            {messages.map((message) => message.role === 'user' ? (
              <UserTurn key={message.id}>
                {message.kind === 'comment' && <div className="mb-1 text-meta text-muted">Board comment · {items.find((item) => item.id === message.focusId)?.title || 'Board'}</div>}
                {message.text}
                <MessageFocus message={message} items={items} onSelect={(id) => updateDoc({ ...latestDocRef.current, selectedId: id })} />
              </UserTurn>
            ) : (
              <div key={message.id} data-turn="agent">
                <Prose>{message.text}</Prose>
                <MessageFocus message={message} items={items} onSelect={(id) => updateDoc({ ...latestDocRef.current, selectedId: id })} />
              </div>
            ))}
            {!messages.length && <div className="py-2"><Prose>Talk through the source, ask a question, or leave a comment on a selected object.</Prose></div>}
            {sending && <div className="py-2 text-meta text-muted" role="status">Simulating a response locally…</div>}
            <div ref={chatEndRef} />
          </div>
          <div className="workspace-chat-compose" role="group" aria-label={doc.session?.displayName ? `Conversation with ${doc.session.displayName}` : 'Conversation'}>
            <Composer
              placeholder={isComment ? `Comment on ${selected?.title || 'the board'}…` : 'Answer, or steer…'}
              value={draft}
              onChange={setDraft}
              model={doc.session?.model || ''}
              level={doc.session?.effort || ''}
              provider={doc.session?.provider || doc.session?.model ? <span className="text-meta text-faint">{[doc.session?.provider, doc.session?.model].filter(Boolean).join(' · ')}</span> : undefined}
              modelInProvider={Boolean(doc.session?.provider || doc.session?.model)}
              textareaRef={composerRef}
              onSend={sendMessage}
              disabled={sending}
              attachable={false}
              padding="px-0 pb-0 pt-0"
              above={selected ? <div className="mb-2 flex min-w-0 items-center gap-1 rounded-chip bg-accent-wash px-2 py-1 text-meta text-accent"><Icon name="shapes" size={12} /><span className="min-w-0 flex-1 truncate">{isComment ? 'Comment on' : 'On board'} · {selected.title}</span><Press kind="ghost" size="sm" className={isComment ? 'bg-selected' : undefined} onClick={() => setIsComment((value) => !value)}>Comment</Press><Press kind="ghost" size="sm" label="Clear selection" onClick={() => { setIsComment(false); updateDoc({ ...latestDocRef.current, selectedId: null }); }}>×</Press></div> : undefined}
            />
            <details className="workspace-preview-states"><summary>Preview task states</summary><StatusControl doc={doc} updateDoc={updateDoc} /></details>
          </div>
        </aside>
      </div>
    </section>
  );
}
