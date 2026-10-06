import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Check,
  Clock3,
  Moon,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { IconButton, Press } from '../../../../../packages/kit/src/primitives.tsx';
import './dialogs.css';

const timeOptions = Array.from({ length: 48 }, (_, index) => {
  const minutes = index * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
});

const defaultSettings = {
  timezone: 'America/Argentina/Buenos_Aires',
  workStart: '09:00',
  workEnd: '17:00',
  wrapTime: '16:45',
  calendar: 'Work calendar',
  transcriptMode: 'manual',
  background: false,
};

function timeLabel(value) {
  if (!value || !/^\d{2}:\d{2}$/.test(value)) return value || '—';
  const [hours, minutes] = value.split(':').map(Number);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function overlap(start, end, event) {
  return event.start && event.end && start < event.end && end > event.start;
}

function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`dialog-field ${className}`}>
      <span className="dialog-field-label">{label}</span>
      {children}
      {hint ? <span className="dialog-field-hint">{hint}</span> : null}
    </label>
  );
}

function DialogFrame({ title, eyebrow, icon: Icon, onClose, children, footer, wide = false, dialogKey }) {
  const rootRef = useRef(null);
  const previousFocus = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    previousFocus.current = document.activeElement;
    const root = rootRef.current;
    const focusable = () => [...root.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    )].filter((element) => element.getAttribute('aria-hidden') !== 'true');
    const first = focusable()[0];
    first?.focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
      } else if (event.key === 'Tab') {
        const items = focusable();
        if (!items.length) return;
        const firstItem = items[0];
        const lastItem = items[items.length - 1];
        if (event.shiftKey && (document.activeElement === firstItem || !root.contains(document.activeElement))) {
          event.preventDefault();
          lastItem.focus();
        } else if (!event.shiftKey && (document.activeElement === lastItem || !root.contains(document.activeElement))) {
          event.preventDefault();
          firstItem.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocus.current?.isConnected) previousFocus.current.focus();
    };
  }, [dialogKey]);

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        className={`day-dialog${wide ? ' day-dialog-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="day-dialog-title"
        ref={rootRef}
      >
        <header className="dialog-header">
          <div className="dialog-heading">
            <span className="dialog-heading-icon"><Icon size={18} strokeWidth={1.8} /></span>
            <div>
              {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
              <h2 id="day-dialog-title">{title}</h2>
            </div>
          </div>
          <IconButton className="dialog-close" name="x" label="Close dialog" size={17} onClick={onClose} />
        </header>
        <div className="dialog-content">{children}</div>
        {footer ? <footer className="dialog-footer">{footer}</footer> : null}
      </section>
    </div>
  );
}

function Actions({ onClose, onSubmit, submitLabel = 'Save changes', disabled = false, note }) {
  return (
    <>
      {note ? <div className="dialog-footer-note">{note}</div> : <span />}
      <div className="dialog-actions">
        <Press kind="quiet" size="comfortable" onClick={onClose}>Cancel</Press>
        <Press kind="primary" size="comfortable" onClick={onSubmit} disabled={disabled}>{submitLabel}</Press>
      </div>
    </>
  );
}

export function Dialogs({ dialog, onClose, onSave, goals = [], events = [], later = [], settings = defaultSettings, onOpenWorkspace }) {
  const kind = dialog?.kind;
  const item = dialog?.item;
  const [error, setError] = useState('');
  const [plan, setPlan] = useState({ id: item?.id, title: item?.title || '', start: item?.start || '15:00', end: item?.end || '15:30', goalId: item?.goalId || '' });
  const [goal, setGoal] = useState({ id: item?.id, title: item?.title || '', purpose: item?.purpose || '', repository: item?.repository || '' });
  const [laterEntry, setLaterEntry] = useState({ id: item?.id, title: item?.title || '' });
  const [draftSettings, setDraftSettings] = useState({ ...defaultSettings, ...(settings || {}) });
  const [away, setAway] = useState({ until: item?.until || '17:00', scope: item?.scope || 'today' });
  const [night, setNight] = useState({ selected: item?.selected || [] });
  const [proposal, setProposal] = useState({ title: item?.title || '', destination: item?.destination || 'plan' });

  useEffect(() => {
    setError('');
    setPlan({ id: item?.id, title: item?.title || '', start: item?.start || '15:00', end: item?.end || '15:30', goalId: item?.goalId || '' });
    setGoal({ id: item?.id, title: item?.title || '', purpose: item?.purpose || '', repository: item?.repository || '' });
    setLaterEntry({ id: item?.id, title: item?.title || '' });
    setDraftSettings({ ...defaultSettings, ...(settings || {}) });
    setAway({ until: item?.until || '17:00', scope: item?.scope || 'today' });
    setNight({ selected: item?.selected || [] });
    setProposal({ title: item?.title || '', destination: item?.destination || 'plan' });
  }, [dialog, item, settings]);

  const conflicts = useMemo(() => events.filter((event) => event.id !== item?.id && overlap(plan.start, plan.end, event)), [events, item?.id, plan.start, plan.end]);
  const invalidWorkWindow = draftSettings.workEnd <= draftSettings.workStart;
  if (!dialog) return null;

  const save = (payload) => {
    setError('');
    onSave?.(kind, payload);
  };
  const route = (workspace) => {
    onClose?.();
    onOpenWorkspace?.(workspace);
  };
  const editEvent = () => onSave?.('edit-event', item);
  const close = () => onClose?.();
  const onCloseStable = () => onClose?.();

  if (kind === 'plan') {
    const invalidTime = !plan.start || !plan.end || plan.end <= plan.start;
    return <DialogFrame dialogKey={kind} title={item?.id ? 'Adjust this block' : 'Plan a time block'} eyebrow="Plan" icon={Clock3} onClose={onCloseStable} footer={<Actions onClose={close} onSubmit={() => {
      if (!plan.title.trim()) return setError('Add a title so this block is easy to recognize.');
      if (invalidTime) return setError('End time must be later than start time.');
      save({ ...(item || {}), ...plan, title: plan.title.trim() });
    }} submitLabel={item?.id ? 'Save block' : 'Add to plan'} disabled={invalidTime} note="Only this prototype plan changes." />}>
      <p className="dialog-intro">Choose a useful window. You can move it any time.</p>
      <Field label="What needs time?"><input autoFocus value={plan.title} onChange={(event) => { setError(''); setPlan({ ...plan, title: event.target.value }); }} placeholder="e.g. Review connector ownership" /></Field>
      <div className="dialog-grid-two">
        <Field label="Starts"><input type="time" step="300" value={plan.start} onInput={(event) => setPlan({ ...plan, start: event.target.value })} /></Field>
        <Field label="Ends"><input type="time" step="300" value={plan.end} onInput={(event) => setPlan({ ...plan, end: event.target.value })} /></Field>
      </div>
      <Field label="Goal" hint="Optional — link this block to one of your goals."><select value={plan.goalId} onChange={(event) => setPlan({ ...plan, goalId: event.target.value })}><option value="">No goal</option>{goals.map((goalItem) => <option value={goalItem.id} key={goalItem.id}>{goalItem.title}</option>)}</select></Field>
      {invalidTime ? <div className="dialog-alert error"><strong>Check the time range</strong><span>End time must be after {timeLabel(plan.start)}.</span></div> : conflicts.length > 0 ? <div className="dialog-alert warning"><strong>This overlaps {conflicts.length === 1 ? 'a calendar event' : `${conflicts.length} calendar events`}</strong><span>{conflicts.map((event) => event.title).join(', ')}. Save anyway if you intend to work around it.</span></div> : null}
      {error ? <div className="dialog-error" role="alert">{error}</div> : null}
      <button className="dialog-text-action" type="button" onClick={() => route('planning')}>Talk through the plan with the agent <ArrowRight size={15} /></button>
    </DialogFrame>;
  }

  if (kind === 'goal') {
    return <DialogFrame dialogKey={kind} title={item ? 'Edit goal' : 'Add a goal'} eyebrow="GOALS" icon={Sparkles} onClose={onCloseStable} footer={<Actions onClose={close} onSubmit={() => {
      if (!goal.title.trim()) return setError('Give this goal a name.');
      save({ ...goal, title: goal.title.trim(), purpose: goal.purpose.trim(), repository: goal.repository.trim() });
    }} submitLabel={item ? 'Save goal' : 'Add goal'} />}>
      <p className="dialog-intro">Keep a useful outcome in view. These details stay in this prototype.</p>
      <Field label="Goal name"><input autoFocus value={goal.title} onChange={(event) => setGoal({ ...goal, title: event.target.value })} placeholder="e.g. Ship the connector refresh" /></Field>
      <Field label="Why it matters"><textarea rows="3" value={goal.purpose} onChange={(event) => setGoal({ ...goal, purpose: event.target.value })} placeholder="A short description of the outcome" /></Field>
      <Field label="Repository or place" hint="Optional"><input value={goal.repository} onChange={(event) => setGoal({ ...goal, repository: event.target.value })} placeholder="e.g. tend" /></Field>
      {error ? <div className="dialog-error" role="alert">{error}</div> : null}
    </DialogFrame>;
  }

  if (kind === 'later') {
    return <DialogFrame dialogKey={kind} title={item ? 'Edit Later item' : 'Save for later'} eyebrow="Later" icon={ArrowRight} onClose={onCloseStable} footer={<Actions onClose={close} onSubmit={() => {
      if (!laterEntry.title.trim()) return setError('Add a short title first.');
      save({ ...laterEntry, title: laterEntry.title.trim() });
    }} submitLabel={item ? 'Save item' : 'Add to Later'} />}>
      <p className="dialog-intro">Park an idea or follow-up without giving it time on today’s plan.</p>
      <Field label="What do you want to remember?"><input autoFocus value={laterEntry.title} onChange={(event) => setLaterEntry({ ...laterEntry, title: event.target.value })} placeholder="e.g. Check notification defaults" /></Field>
      {item?.source ? <div className="dialog-source">From <strong>{item.source}</strong></div> : null}
      {error ? <div className="dialog-error" role="alert">{error}</div> : null}
    </DialogFrame>;
  }

  if (kind === 'settings') {
    const settingsPreview = [
      draftSettings.calendar !== 'Hidden' ? 'Calendar events stay visible on Day.' : 'Calendar events are hidden from Day.',
      draftSettings.transcriptMode === 'manual' ? 'Meeting notes open only when you ask.' : 'You will be notified when a recording is ready.',
      'Every review stays in view until you explicitly choose background continuation.',
    ];
    return <DialogFrame dialogKey={kind} title="Day settings" eyebrow="Settings" icon={Settings2} onClose={onCloseStable} footer={<Actions onClose={close} onSubmit={() => save({ ...draftSettings })} submitLabel="Save settings" disabled={invalidWorkWindow} note="Changes are simulated in this prototype." />}>
      <p className="dialog-intro">Set the shape of your day. Changes stay staged until you save.</p>
      <Field label="Time zone"><select value={draftSettings.timezone} onChange={(event) => setDraftSettings({ ...draftSettings, timezone: event.target.value })}><option value="America/Argentina/Buenos_Aires">Buenos Aires · ART</option><option value="America/Los_Angeles">Los Angeles · PT</option><option value="America/New_York">New York · ET</option><option value="Europe/London">London · GMT/BST</option></select></Field>
      <div className="dialog-grid-two"><Field label="Workday starts"><select value={draftSettings.workStart} onChange={(event) => setDraftSettings({ ...draftSettings, workStart: event.target.value })}>{timeOptions.map((time) => <option key={time}>{time}</option>)}</select></Field><Field label="Workday ends"><select value={draftSettings.workEnd} onChange={(event) => setDraftSettings({ ...draftSettings, workEnd: event.target.value })}>{timeOptions.map((time) => <option key={time}>{time}</option>)}</select></Field></div>
      {invalidWorkWindow ? <div className="dialog-alert error"><strong>Check the workday hours</strong><span>End time must be later than start time.</span></div> : null}
      <Field label="Wrap-up reminder"><select value={draftSettings.wrapTime} onChange={(event) => setDraftSettings({ ...draftSettings, wrapTime: event.target.value })}>{timeOptions.map((time) => <option key={time}>{time}</option>)}</select></Field>
      <div className="dialog-options">
        <Field label="Calendar on Day"><select value={draftSettings.calendar || 'Work calendar'} onChange={(event) => setDraftSettings({ ...draftSettings, calendar: event.target.value })}><option value="Work calendar">Work calendar</option><option value="Hidden">Hidden</option></select></Field>
        <Field label="Recording follow-up"><select value={draftSettings.transcriptMode} onChange={(event) => setDraftSettings({ ...draftSettings, transcriptMode: event.target.value })}><option value="manual">Only when I ask</option><option value="notify">Notify when a recording is ready</option></select></Field>
        <p className="dialog-intro">Reviews stay in the foreground. You can choose background continuation for an individual task while working on it.</p>
      </div>
      <div className="dialog-preview"><span className="eyebrow">WHAT CHANGES</span>{settingsPreview.map((line) => <span key={line}><Check size={14} />{line}</span>)}</div>
    </DialogFrame>;
  }

  if (kind === 'away') {
    return <DialogFrame dialogKey={kind} title="Set an away window" eyebrow="Availability" icon={Clock3} onClose={onCloseStable} footer={<Actions onClose={close} onSubmit={() => save({ ...away })} submitLabel="Save away window" note="This only updates the prototype’s availability card." />}>
      <p className="dialog-intro">Make the time you are away visible so the day plan can stay realistic.</p>
      <Field label="Back at"><select value={away.until} onChange={(event) => setAway({ ...away, until: event.target.value })}>{timeOptions.filter((time) => time > '14:30').map((time) => <option key={time}>{time}</option>)}</select></Field>
      <Field label="Applies to"><select value={away.scope} onChange={(event) => setAway({ ...away, scope: event.target.value })}><option value="today">Today only</option><option value="recurring">Every weekday</option></select></Field>
      <div className="dialog-alert info"><strong>Simulated availability change</strong><span>Your status will show away until {timeLabel(away.until)} {away.scope === 'today' ? 'today' : 'on weekdays'}.</span></div>
    </DialogFrame>;
  }

  if (kind === 'night') {
    const toggle = (id) => setNight((value) => ({ ...value, selected: value.selected.includes(id) ? value.selected.filter((entry) => entry !== id) : [...value.selected, id] }));
    return <DialogFrame dialogKey={kind} title="Prepare overnight work" eyebrow="Overnight plan" icon={Moon} onClose={onCloseStable} footer={<><span className="dialog-footer-note">No work starts until you choose it.</span><div className="dialog-actions"><Press kind="quiet" size="comfortable" onClick={close}>Cancel</Press><Press kind="quiet" size="comfortable" onClick={() => save({ selected: night.selected })} disabled={!night.selected.length}>Save draft selection</Press><Press kind="primary" size="comfortable" onClick={() => onSave('night-discuss', {selected:night.selected})}>Discuss overnight plan</Press></div></>}>
      <p className="dialog-intro">Pick items from Later to bring into the discussion. This only prepares a draft selection.</p>
      {later.length ? <div className="dialog-choice-list">{later.map((entry) => <label className="dialog-choice" key={entry.id}><input type="checkbox" checked={night.selected.includes(entry.id)} onChange={() => toggle(entry.id)} /><span className="dialog-choice-check"><Check size={14} /></span><span><strong>{entry.title}</strong><small>{entry.source || 'Saved in Later'}</small></span></label>)}</div> : <div className="dialog-alert info"><strong>Nothing in Later yet</strong><span>Add an item to Later before preparing an overnight selection.</span></div>}
      <div className="dialog-alert info"><strong>Draft preview</strong><span>{night.selected.length ? `${night.selected.length} ${night.selected.length === 1 ? 'Later item' : 'Later items'} selected for discussion.` : 'No work is selected; nothing will start.'}</span></div>
    </DialogFrame>;
  }

  if (kind === 'proposal') {
    const destinationText = proposal.destination === 'plan' ? 'Add a time block to today’s plan' : 'Save this as a Later item';
    return <DialogFrame dialogKey={kind} title="Review this proposal" eyebrow="Proposal" icon={Sparkles} onClose={onCloseStable} footer={<Actions onClose={close} onSubmit={() => {
      if (!proposal.title.trim()) return setError('Add a title for the proposed change.');
      save({ title: proposal.title.trim(), destination: proposal.destination });
    }} submitLabel={proposal.destination === 'plan' ? 'Choose a time' : 'Add to Later'} note="Only the prototype plan changes. Nothing is sent externally." />}>
      <p className="dialog-intro">Review the small change before it touches your day.</p>
      <Field label="Proposed item"><input autoFocus value={proposal.title} onChange={(event) => setProposal({ ...proposal, title: event.target.value })} placeholder="Describe the proposed change" /></Field>
      <Field label="Put it here"><select value={proposal.destination} onChange={(event) => setProposal({ ...proposal, destination: event.target.value })}><option value="plan">Today’s plan</option><option value="later">Later list</option></select></Field>
      <div className="proposal-effect"><span className="proposal-effect-icon"><ArrowRight size={16} /></span><div><span className="eyebrow">ONE CHANGE</span><strong>{proposal.title.trim() || 'Your proposed item'}</strong><small>{destinationText}</small></div></div>
      {error ? <div className="dialog-error" role="alert">{error}</div> : null}
      <button className="dialog-text-action" type="button" onClick={() => route('proposal')}>Discuss the proposal with the agent <ArrowRight size={15} /></button>
    </DialogFrame>;
  }

  if (kind === 'event') {
    const canReview = item?.type === 'meeting' && item?.recording === true;
    return <DialogFrame dialogKey={kind} title={item?.title || 'Calendar event'} eyebrow={item?.type === 'personal' ? 'Personal' : 'Calendar'} icon={CalendarDays} onClose={onCloseStable} footer={<Actions onClose={close} onSubmit={() => save({ id: item?.id, action: 'hide' })} submitLabel="Hide from Day" note="Only your Day view changes." />}>
      <div className="event-detail-time"><CalendarDays size={16} /><strong>{timeLabel(item?.start)} – {timeLabel(item?.end)}</strong><span>Monday, 5 October</span></div>
      {item?.detail ? <p className="event-detail-copy">{item.detail}</p> : null}
      {item?.type === 'personal' ? <div className="dialog-alert info"><strong>Personal time</strong><span>This is a personal calendar block. No meeting recording is attached.</span></div> : null}
      {item?.type === 'meeting' ? <button className="dialog-text-action" type="button" onClick={editEvent}>Adjust this time block <Clock3 size={15} /></button> : null}
      {canReview ? <button className="dialog-text-action" type="button" onClick={() => route('transcript')}>Review meeting notes with the agent <ArrowRight size={15} /></button> : null}
    </DialogFrame>;
  }

  return null;
}

export default Dialogs;
