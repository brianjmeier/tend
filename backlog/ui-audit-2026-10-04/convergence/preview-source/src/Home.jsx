import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  Coffee,
  FileText,
  Moon,
  Sun,
  Users,
} from 'lucide-react';
import { IconButton, Press } from '../../../../../packages/kit/src/primitives.tsx';
import './home.css';

const DAY_MINUTES = 14 * 60 + 55;
const collabKinds = ['transcript', 'planning', 'proposal', 'catchup', 'wrapup'];

function timeValue(value) {
  if (typeof value !== 'string') return null;
  const twelveHour = value.match(/(\d{1,2}):(\d{2})\s*(am|pm)/i);
  if (twelveHour) {
    let hours = Number(twelveHour[1]) % 12;
    if (twelveHour[3].toLowerCase() === 'pm') hours += 12;
    return hours * 60 + Number(twelveHour[2]);
  }
  const match = value.match(/(?:^|T)(\d{1,2}):(\d{2})/);
  if (match) return Number(match[1]) * 60 + Number(match[2]);
  return null;
}

function prettyTime(value) {
  const total = timeValue(value);
  if (total === null) return value || 'Time not set';
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function spanLabel(event) {
  return `${prettyTime(event.start)} – ${prettyTime(event.end)}`;
}

function deskFor(item) {
  return collabKinds.includes(item?.kind) ? item.kind : 'catchup';
}

export function getReviewCount(events = [], activities = []) {
  return events.filter(event => event.type === 'meeting' && event.recording === true).length
    + activities.filter(item => ['proposal', 'catchup'].includes(item.kind)).length;
}

function statusText(state) {
  const labels = {
    ready: 'Ready',
    reading: 'In progress',
    waiting: 'Waiting',
    error: 'Needs attention',
    paused: 'Paused',
  };
  return labels[state] || state || 'In progress';
}

function EventGlyph({ event }) {
  if (event.type === 'personal') return <Coffee size={16} strokeWidth={1.8} />;
  if (event.type === 'focus') return <Sun size={16} strokeWidth={1.8} />;
  return <Users size={16} strokeWidth={1.8} />;
}

export function Home({
  goals = [],
  events = [],
  later = [],
  activities = [],
  onOpenWorkspace = () => {},
  onOpenDialog = () => {},
  onSelectEvent = () => {},
  onToggleLater = () => {},
  tab = 'plan',
}) {
  const [showEarlier, setShowEarlier] = useState(false);
  const [showAllLater, setShowAllLater] = useState(false);

  const orderedEvents = useMemo(() => [...events].sort((a, b) => {
    return (timeValue(a.start) ?? 0) - (timeValue(b.start) ?? 0);
  }), [events]);
  const earlier = orderedEvents.filter(event => {
    const end = timeValue(event.end);
    return end !== null && end <= DAY_MINUTES;
  });
  const upcoming = orderedEvents.filter(event => {
    const end = timeValue(event.end);
    return end === null || end > DAY_MINUTES;
  });
  const conflicts = orderedEvents.flatMap((event, index) => {
    const end = timeValue(event.end);
    if (timeValue(event.start) === null || end === null) return [];
    const other = orderedEvents.slice(index + 1).find(candidate => {
      const otherStart = timeValue(candidate.start);
      const otherEnd = timeValue(candidate.end);
      return otherStart !== null && otherEnd !== null && otherStart < end && otherEnd > timeValue(event.start);
    });
    return other ? [{ first: event, second: other }] : [];
  });
  const recordingReady = orderedEvents.find(event => event.type === 'meeting' && event.recording === true);

  const toggleDone = id => onToggleLater(id);

  return (
    <section className="day-home">
      {tab === 'plan' && (
        <div className="day-home__body">
          <section className="day-home__main-column">
            <div className="day-home__section-head">
              <div>
                <div className="day-home__eyebrow">Schedule</div>
                <h2>Today, at a glance</h2>
              </div>
              <Press kind="quiet" size="comfortable" icon="plus" onClick={() => onOpenDialog('plan')}>Add to plan</Press>
            </div>

            {conflicts.length > 0 && (
              <div className="day-home__conflict" role="status">
                <span className="day-home__conflict-mark">!</span>
                <div><strong>There’s an overlap in your schedule</strong><span>{conflicts[0].first.title} and {conflicts[0].second.title} run at the same time. Adjust either block to make room.</span></div>
                <button onClick={() => onOpenDialog('event', { ...conflicts[0].first, action: 'adjust-overlap', conflictingEvent: conflicts[0].second })}>Adjust event <ArrowRight size={14} /></button>
              </div>
            )}

            {recordingReady && (
              <div className="day-home__recording-review">
                <span className="day-home__recording-icon"><FileText size={16} /></span>
                <div><strong>{recordingReady.title}</strong><span>Recording ready</span></div>
                <button onClick={() => onOpenWorkspace('transcript')}>Review together <ArrowUpRight size={14} /></button>
              </div>
            )}

            {earlier.length > 0 && (
              <div className="day-home__earlier">
                <button className="day-home__group-toggle" aria-expanded={showEarlier} onClick={() => setShowEarlier(value => !value)}>
                  <ChevronDown className={showEarlier ? 'rotated' : ''} size={16} /> Earlier <span>{earlier.length}</span>
                </button>
                {showEarlier && <div className="day-home__event-list day-home__event-list--earlier">{earlier.map(event => <EventRow key={event.id} event={event} onSelectEvent={onSelectEvent} onOpenWorkspace={onOpenWorkspace} />)}</div>}
              </div>
            )}

            <div className="day-home__next-up">
              <div className="day-home__group-title"><span className="day-home__now-dot" /> Next up <span className="day-home__now-label">14:55 now</span></div>
              {upcoming.length ? (
                <div className="day-home__event-list">{upcoming.map((event, index) => <EventRow key={event.id} event={event} first={index === 0} onSelectEvent={onSelectEvent} onOpenWorkspace={onOpenWorkspace} />)}</div>
              ) : (
                <div className="day-home__empty">Nothing else on the calendar today. Take the afternoon at your own pace.</div>
              )}
            </div>

            <div className="day-home__desk-strip">
              <div><span className="day-home__eyebrow">Shared workspaces</span><strong>Pick up where you left off</strong></div>
              <button onClick={() => onOpenWorkspace('planning')}><FileText size={15} /> Plan with Day <ArrowUpRight size={14} /></button>
            </div>
          </section>

          <aside className="day-home__side-column">
            <section className="day-home__side-section">
              <div className="day-home__side-heading"><div><span className="day-home__eyebrow">In view</span><h2>Goals</h2></div><IconButton name="plus" label="Add a goal" size={15} box={28} onClick={() => onOpenDialog('goal')} /></div>
              {goals.length ? <div className="day-home__goals">{goals.map(goal => <button className="day-home__goal" key={goal.id} onClick={() => onOpenDialog('goal', goal)}><span className="day-home__goal-marker" aria-hidden="true" /><span><strong>{goal.title}</strong><small>{goal.purpose || goal.repository || 'Today’s focus'}</small></span><ArrowUpRight size={14} /></button>)}</div> : <div className="day-home__side-empty">A little direction for the day?<button onClick={() => onOpenDialog('goal')}>Add a goal <ArrowRight size={13} /></button></div>}
            </section>

            <section className="day-home__side-section day-home__later">
              <div className="day-home__side-heading"><div><span className="day-home__eyebrow">Saved for later</span><h2>Later <span>{later.length}</span></h2></div><IconButton name="plus" label="Add something for later" size={15} box={28} onClick={() => onOpenDialog('later')} /></div>
              {later.length ? <div className="day-home__later-list">{(showAllLater ? later : later.slice(0, 3)).map(item => <div className={`day-home__later-item ${item.completed ? 'is-done' : ''}`} key={item.id}><button className="day-home__later-check" onClick={() => toggleDone(item.id)} aria-label={item.completed ? 'Mark incomplete' : 'Mark complete'}>{item.completed && <Check size={12} />}</button><button className="day-home__later-title" onClick={() => onOpenDialog('later', item)}><strong>{item.title}</strong><small>{item.source || 'Added today'}</small></button><button className="day-home__later-open" onClick={() => onOpenDialog('later', item)} aria-label={`Edit ${item.title}`}><ArrowUpRight size={14} /></button></div>)}</div> : <div className="day-home__side-empty">Save a thought for another time.<button onClick={() => onOpenDialog('later')}>Add to Later <ArrowRight size={13} /></button></div>}
              {later.length > 3 && <button className="day-home__see-all" onClick={() => setShowAllLater(!showAllLater)}>{showAllLater ? 'Show fewer' : `See all ${later.length} items`} <ArrowRight size={13} /></button>}
            </section>

            <section className="day-home__wrap-card"><div className="day-home__wrap-icon"><Moon size={16} /></div><div className="day-home__wrap-copy"><strong>Wrap up</strong><span>Review what carries forward.</span></div><div className="day-home__wrap-actions"><Press kind="quiet" size="comfortable" icon="arrow_ur" onClick={() => onOpenWorkspace('wrapup')}>Discuss</Press><Press kind="ghost" size="comfortable" onClick={() => onOpenDialog('night')}>Prepare overnight</Press></div></section>
          </aside>
        </div>
      )}

      {tab === 'reviews' && <Reviews events={orderedEvents} activities={activities} onSelectEvent={onSelectEvent} onOpenWorkspace={onOpenWorkspace} />}
      {tab === 'later' && <div className="day-home__body"><section className="day-home__main-column day-home__side-section"><div className="day-home__section-head"><div><div className="day-home__eyebrow">Saved for later</div><h2>Later · {later.length} items</h2></div><IconButton name="plus" label="Add something for later" size={15} box={28} onClick={() => onOpenDialog('later')} /></div><div className="day-home__later-list">{later.map(item => <div className={`day-home__later-item ${item.completed ? 'is-done' : ''}`} key={item.id}><button className="day-home__later-check" onClick={() => toggleDone(item.id)} aria-label={item.completed ? 'Mark incomplete' : 'Mark complete'}>{item.completed && <Check size={12} />}</button><button className="day-home__later-title" onClick={() => onOpenDialog('later', item)}><strong>{item.title}</strong><small>{item.source || 'Added today'}</small></button><button className="day-home__later-open" onClick={() => onOpenDialog('later', item)} aria-label={`Edit ${item.title}`}><ArrowUpRight size={14} /></button></div>)}</div><div className="day-home__wrap-card"><div className="day-home__wrap-icon"><Moon size={16} /></div><div className="day-home__wrap-copy"><strong>Tonight</strong><span>Prepare a local preview of what carries forward.</span></div><Press kind="quiet" size="comfortable" onClick={() => onOpenDialog('night')}>Prepare overnight</Press></div></section></div>}{tab === 'activity' && <Activity activities={activities} onOpenWorkspace={onOpenWorkspace} />}
    </section>
  );
}

function EventRow({ event, first, onSelectEvent, onOpenWorkspace }) {
  const isPersonal = event.type === 'personal';
  const isMeeting = event.type === 'meeting';
  const isEnded = (timeValue(event.end) ?? DAY_MINUTES + 1) <= DAY_MINUTES;
  return (
    <div className={`day-home__event ${first ? 'is-next' : ''} ${isEnded ? 'is-ended' : ''}`}>
      <div className="day-home__event-time"><strong>{prettyTime(event.start)}</strong><span>{prettyTime(event.end)}</span></div>
      <span className={`day-home__event-glyph ${isPersonal ? 'is-personal' : ''}`}><EventGlyph event={event} /></span>
      <button className="day-home__event-info" onClick={() => onSelectEvent(event)}><strong>{event.title}</strong><span>{event.detail || (isMeeting ? 'Meeting' : isPersonal ? 'Personal time' : 'Focus time')}</span></button>
      <span className={`day-home__event-type ${isPersonal ? 'is-personal' : ''}`}>{isPersonal ? 'Personal' : isMeeting ? 'Meeting' : 'Focus'}</span>
      {isPersonal ? <span className="day-home__personal-note">Personal block</span> : isMeeting ? <button className="day-home__event-action" onClick={() => event.recording ? onOpenWorkspace('transcript') : onSelectEvent(event)}>{event.recording ? 'Review recording' : 'Event details'} <ArrowUpRight size={13} /></button> : <button className="day-home__event-action" onClick={() => onOpenWorkspace('planning')}>Open plan <ArrowUpRight size={13} /></button>}
    </div>
  );
}

function Reviews({ events, activities, onSelectEvent, onOpenWorkspace }) {
  const meetings = events.filter(event => event.type === 'meeting' && event.recording === true);
  const reviewActivities = activities.filter(item => ['proposal', 'catchup'].includes(item.kind));
  return (
    <div className="day-home__tab-page">
      <div className="day-home__page-heading"><div><span className="day-home__eyebrow">Needs a look</span><h2>Reviews</h2><p>Meetings and decisions you can review.</p></div><div className="day-home__review-total">{meetings.length + reviewActivities.length}<span>to review</span></div></div>
      <div className="day-home__review-layout">
        <section className="day-home__review-list"><div className="day-home__list-heading">Meetings <span>{meetings.length}</span></div>
          {meetings.length ? meetings.map(event => <div className="day-home__review-row" key={event.id}><div className="day-home__review-time"><CalendarDays size={15} /><span>{spanLabel(event)}</span></div><button className="day-home__review-title" onClick={() => onSelectEvent(event)}><strong>{event.title}</strong><span>{event.detail || 'Meeting'} · Recording ready</span></button><button className="day-home__review-open" onClick={() => onOpenWorkspace('transcript')}>Review recording <ArrowUpRight size={14} /></button></div>) : <div className="day-home__empty">No recordings to review.</div>}
        </section>
        <section className="day-home__review-list"><div className="day-home__list-heading">Decisions and proposals <span>{reviewActivities.length}</span></div>
          {reviewActivities.length ? reviewActivities.map(item => <ActivityRow key={item.id} item={item} onOpenWorkspace={onOpenWorkspace} />) : <div className="day-home__empty">No proposals waiting for review.</div>}
        </section>
      </div>
    </div>
  );
}

function Activity({ activities, onOpenWorkspace }) {
  const [filter, setFilter] = useState('all');
  const shown = activities.filter(item => filter === 'all' || item.state === filter);
  return (
    <div className="day-home__tab-page">
      <div className="day-home__page-heading"><div><span className="day-home__eyebrow">Day updates</span><h2>Activity</h2><p>See what has moved and continue in the shared workspace.</p></div><span className="day-home__simulated">Interactive prototype · simulated agent</span></div>
      <div className="day-home__activity-filters" role="group" aria-label="Filter activity">
        {[['all', 'All'], ['reading', 'In progress'], ['waiting', 'Waiting for you'], ['ready', 'Ready'], ['error', 'Needs attention'], ['paused', 'Paused']].map(([value, label]) => <button key={value} className={filter === value ? 'is-selected' : ''} onClick={() => setFilter(value)}>{label}</button>)}
      </div>
      {shown.length ? <div className="day-home__activity-list">{shown.map(item => <ActivityRow key={item.id} item={item} onOpenWorkspace={onOpenWorkspace} />)}</div> : <div className="day-home__empty day-home__empty--large">No {filter === 'all' ? '' : `${statusText(filter).toLowerCase()} `}activity yet.</div>}
      <div className="day-home__desk-links"><span>Workspaces</span>{collabKinds.map(kind => <button key={kind} onClick={() => onOpenWorkspace(kind)}>{kind === 'transcript' ? 'Transcript review' : kind === 'planning' ? 'Planning' : kind === 'proposal' ? 'Proposal' : kind === 'catchup' ? 'Catch-up' : 'Wrap-up'} <ArrowUpRight size={13} /></button>)}</div>
    </div>
  );
}

function ActivityRow({ item, onOpenWorkspace }) {
  const kind = deskFor(item);
  return <div className="day-home__activity-row"><span className={`day-home__activity-state state-${item.state || 'reading'}`}><span />{statusText(item.state)}</span><div className="day-home__activity-copy"><strong>{item.title}</strong><span>{item.detail || 'Shared desk updated'}{item.source ? ` · ${item.source}` : ''}</span></div><button onClick={() => onOpenWorkspace(kind)}>Resume <ArrowUpRight size={14} /></button></div>;
}
