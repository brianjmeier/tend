import { useEffect, useState } from 'react';
import { Icon } from '../../../../../packages/kit/src/icons.tsx';
import { SidebarRow, SidebarSection } from '../../../../../packages/kit/src/rows.tsx';
import { PageHeader, PaneTab, PaneTabs } from '../../../../../packages/kit/src/panes.tsx';
import { IconButton, Press } from '../../../../../packages/kit/src/primitives.tsx';
import './chrome.css';
import { useScreen } from '../../../../../packages/kit/src/screen';

const SIDEBAR_SECTIONS = [
  {
    id: 'day', label: 'Day', icon: 'clock', machine: 'dev-brian', count: 2, needsYou: 1,
    rows: [
      { id: 'day-assistant', name: 'Day assistant (fork) (fork)', state: 'needs', age: '1h', kind: 'transcript' },
      { id: 'day-report', name: 'Day report · 2026-09-29', state: 'settled', age: '2h', kind: 'wrapup' },
    ],
  },
  {
    id: 'workers', label: 'Workers', icon: 'users', machine: 'dev-brian', count: 5, needsYou: 1,
    rows: [
      { id: 'worker-preview', name: 'Prototype Previews and UI QA', state: 'needs', age: '21d' },
      { id: 'worker-meeting', name: 'Meeting Action Points and Notes', state: 'settled', age: '5m' },
      { id: 'worker-dashboard', name: 'Design Monorepo Dashboard', state: 'resting', age: '19d' },
      { id: 'worker-wif', name: 'Port Fail-Closed WIF Provider', state: 'resting', age: '26d' },
      { id: 'worker-review', name: 'Review Impersonation Security', state: 'resting', age: '27d' },
    ],
  },
  {
    id: 'pull-requests', label: 'Pull Requests', icon: 'git', machine: 'dev-brian', count: 33, needsYou: 8, add: false,
    rows: [
      { id: 'pr-3747', name: '#3747 feat(agent): verify Deadlines', state: 'needs', age: '0m' },
      { id: 'pr-3662', name: '#3662 fix(db): deny deactivation', state: 'needs', age: '1h' },
      { id: 'pr-3757', name: '#3757 docs(arch): propose PR', state: 'working', age: '2h' },
      { id: 'pr-3119', name: '#3119 docs(arch): ADR-053', state: 'settled', age: '1d' },
    ],
  },
  { id: 'backlog', label: 'Backlog', icon: 'list', machine: 'dev-brian', count: 70, needsYou: 1, rows: [
    { id: 'backlog-needs', name: 'Needs review', state: 'needs', age: '0m' },
    { id: 'backlog-all', name: 'All backlog', state: 'resting', age: '70' },
  ] },
  { id: 'shells', label: 'Shells', icon: 'terminal', machine: 'dev-brian', count: 1, rows: [
    { id: 'shell-local', name: 'Local shells', state: 'working', age: '1' },
  ] },
  { id: 'tunnels', label: 'Tunnels', icon: 'cable', machine: 'local', count: 0, rows: [] },
  { id: 'retrospective', label: 'Retrospective', icon: 'archive', machine: 'dev-brian', count: 5, rows: [
    { id: 'retro-current', name: 'Current week', state: 'settled', age: '5' },
  ] },
  { id: 'pantry', label: 'Pantry', icon: 'package', machine: 'dev-brian', count: 0, rows: [] },
];

const INITIAL_OPEN = { day: true, workers: true, 'pull-requests': true, backlog: false, shells: false, tunnels: false, retrospective: false, pantry: false };
const DAY_TABS = [
  ['plan', 'Plan'],
  ['reviews', 'Reviews'],
  ['later', 'Later'],
];

function workspaceForRow(row) {
  return row.kind || null;
}

export function TendSidebar({ collapsed, onCollapse, onHome, onOpenWorkspace, onOpenDialog, onOutside }) {
  const [isCollapsed, setIsCollapsed] = useState(Boolean(collapsed));
  const [openSections, setOpenSections] = useState(INITIAL_OPEN);

  useEffect(() => setIsCollapsed(Boolean(collapsed)), [collapsed]);

  const toggleCollapsed = () => {
    const next = !isCollapsed;
    setIsCollapsed(next);
    onCollapse?.(next);
  };
  const toggleSection = (section) => setOpenSections((current) => ({ ...current, [section]: !current[section] }));
  const visitSection = (section) => section.id === 'day' ? onHome?.() : onOutside?.(section.label);
  const openRow = (section, row) => {
    const workspace = workspaceForRow(row);
    if (workspace) onOpenWorkspace?.(workspace);
    else onOutside?.(`${section.label} · ${row.name}`);
  };

  return (
    <aside className={`tend-sidebar${isCollapsed ? ' is-collapsed' : ''}`} aria-label="Tend navigation">
      <div className="tend-sidebar__brand">
        <span className="tend-sidebar__wordmark"><Icon name="leaf" size={19} />{isCollapsed ? null : <span>Tend</span>}</span>
        <IconButton
          name="panel_left"
          label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          size={15}
          box={30}
          onClick={toggleCollapsed}
        />
      </div>

      <div className="tend-sidebar__sections">
        {SIDEBAR_SECTIONS.map((section) => isCollapsed ? (
          <div className="tend-sidebar__rail-item" key={section.id} title={section.label}>
            <IconButton
              name={section.icon}
              label={section.label}
              size={16}
              box={36}
              active={section.id === 'day'}
              onClick={() => visitSection(section)}
            />
          </div>
        ) : (
          <section className="tend-sidebar__section" key={section.id}>
            <SidebarSection
              label={section.label}
              icon={section.icon}
              count={section.count}
              needsYou={section.needsYou}
              machine={section.machine}
              add={section.add !== false}
              open={openSections[section.id]}
              onToggle={() => toggleSection(section.id)}
              onOpen={() => visitSection(section)}
              onAdd={() => onOutside?.(`Add to ${section.label}`)}
            />
            {openSections[section.id] && section.rows.map((row) => (
              <SidebarRow
                key={row.id}
                name={row.name}
                state={row.state}
                age={row.age}
                selected={section.id === 'day' && row.id === 'day-assistant'}
                onOpen={() => openRow(section, row)}
              />
            ))}
            {openSections[section.id] && section.count > section.rows.length ? (
              <button className="tend-sidebar__more" onClick={() => onOutside?.(`${section.label} · more`)}>+ {section.count - section.rows.length} more</button>
            ) : null}
          </section>
        ))}
      </div>

      <div className="tend-sidebar__footer">
        <div className="tend-sidebar__footer-actions">
          <IconButton name="archive" label="Archive" size={15} box={30} onClick={() => onOutside?.('Archive')} />
          <IconButton name="settings" label="Settings" size={15} box={30} onClick={() => onOpenDialog?.('settings')} />
        </div>
        {isCollapsed ? null : <Press kind="ghost" size="sm" icon="cable" onClick={() => onOutside?.('Machines')}>2 machines</Press>}
      </div>
    </aside>
  );
}

export function TendHeader({ workspace, workspaceTitle, tab, onTab, onHome, onOpenDialog, onSearch, awayWindow, reviewCount = 0, onOpenWorkspace, onOutside, transcriptTitle }) {
  const phone = useScreen().kind === 'phone';
  const hasWorkspace = Boolean(workspace);
  const activeSession = Boolean(workspace);
  const activeReport = false;
  const showDeskTab = false;
  const awayUntil = typeof awayWindow === 'string' ? awayWindow : awayWindow?.until;
  const isAway = Boolean(awayWindow) && awayUntil !== 'off';
  const awayLabel = isAway ? `AFK · ${awayUntil || 'on'}` : 'AFK · off';
  const selectWorkspace = (kind, name) => {
    if (onOpenWorkspace) onOpenWorkspace(kind);
    else onOutside?.(name);
  };

  return (
    <header className="tend-header">
      <PaneTabs
        className="tend-header__pane-tabs"
        onAdd={() => onSearch?.()}
        onMore={() => onOpenDialog?.('settings')}
      >
        <PaneTab label={hasWorkspace ? `Day Assistant | ${(workspaceTitle || transcriptTitle || "Conversation").replace(/ — working notes$/, "")}` : "Day Assistant"} kind="session" active={activeSession} state="needs" closable={false} onSelect={() => selectWorkspace(workspace || 'transcript', workspaceTitle || 'Day assistant')} />
        <PaneTab label="Day report · 2026-09-29" kind="session" active={activeReport} state="settled" closable={false} onSelect={() => selectWorkspace('wrapup', 'Day report')} />
        {showDeskTab ? <PaneTab label={workspaceTitle || workspace} kind="desk" active closable={false} onSelect={() => selectWorkspace(workspace, workspaceTitle || workspace)} /> : null}
        <PaneTab label="Day" kind="home" active={!hasWorkspace} closable={false} onSelect={onHome} />
        <PaneTab label="Workers" kind="station" closable={false} onSelect={() => onOutside?.('Workers')} />
      </PaneTabs>

      {!hasWorkspace && <>
      <PageHeader
        phone={phone}
        title={hasWorkspace ? workspaceTitle || 'Day workspace' : 'Day'}
        sub="Mon 5 Oct · 14:55"
        className="tend-header__page-title"
      >
        <div className="tend-header__tools">
          <Press className="tend-header__day-action" kind="quiet" size="md" icon="clock" onClick={onHome}>Day</Press>
          <Press className="tend-header__night-action" kind="ghost" size="md" icon="moon" onClick={() => onOpenDialog?.('night')}>Night</Press>
          <IconButton className="tend-header__night-compact" name="moon" label="Night work" size={15} box={30} onClick={() => onOpenDialog?.('night')} />
          <Press className="tend-header__away-action" kind={isAway ? 'accent' : 'ghost'} size="md" icon="moon" onClick={() => onOpenDialog?.('away')} title={isAway ? `Away until ${awayUntil || 'you return'}` : 'Set an away window'}><span>{awayLabel}</span></Press>
          <span className="tend-header__divider" />
          <IconButton name="search" label="Search Day" size={16} box={30} onClick={onSearch} />
          <IconButton name="settings" label="Day settings" size={16} box={30} onClick={() => onOpenDialog?.('settings')} />
        </div>
      </PageHeader>

      <nav className="tend-header__day-tabs" aria-label="Day views" role="tablist">
        {DAY_TABS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={tab === value ? 'is-selected' : ''}
            onClick={() => onTab?.(value)}
        >
            {label}{value === 'reviews' && reviewCount > 0 ? <span className="tend-header__review-count">{reviewCount}</span> : null}
          </button>
        ))}
      </nav>
      </>}
    </header>
  );
}
