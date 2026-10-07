"""Four source-grounded station design canvases. Design artifacts only."""
import json
import sys
from html import escape
from pathlib import Path
from specimen import (
    section, sample, row, button, actions, field, select, switch, plate,
    notice, empty, menu, prose, state, chip, codeblock, icon, avatar, write_board,
)

ROOT = Path(__file__).parent
PREFIX = "examples/stations/brian/stations/"


def stack(*parts):
    return '<div class="stack">' + ''.join(parts) + '</div>'


def columns(*parts):
    return '<div class="cols">' + ''.join('<div class="stack">' + p + '</div>' for p in parts) + '</div>'


def tabs(labels, active):
    return '<div class="tabs" role="tablist">' + ''.join(
        f'<button type="button" role="tab" aria-selected="{str(label == active).lower()}" class="tab{" active" if label == active else ""}">{escape(label)}</button>'
        for label in labels
    ) + '</div>'


def heading(title, subtitle, controls='', glyph=''):
    return '<header class="inline">' + (icon(glyph, 20) if glyph else '') + (
        f'<div><h3>{escape(title)}</h3><p class="caption">{escape(subtitle)}</p></div>'
        '<span class="spacer"></span>' + controls + '</header><hr>'
    )


def human(text, author="You"):
    return f'<div class="turn user"><small>{escape(author)}</small>{escape(text)}</div>'


def agent(text, context):
    return f'<div class="turn agent"><small>{escape(context)}</small>{escape(text)}</div>'


def composer(words='', action='Send', detail='Fake 2 · Medium'):
    return '<div class="composer">' + field('Message', words, multiline=True) + (
        '<div class="composer-foot">' + icon('paperclip') + f'<small>{escape(detail)}</small>' +
        button(action, icon_name='send') + '</div></div>'
    )


def option(letter, title, body, selected=False, faded=False):
    return f'<div class="option{" selected" if selected else ""}{" faded" if faded else ""}"><strong><span class="mono">{escape(letter)}</span> · {escape(title)}</strong><p>{escape(body)}</p></div>'


def gates(tones=('none', 'none', 'none', 'none'), words=('Unread', 'Not read', 'Not read', 'Not ready')):
    return '<div><div class="gate-labels"><span>CI</span><span>Review</span><span>Rebase</span><span>Merge</span></div><div class="gates">' + ''.join(
        f'<span class="gate {tone}">{escape(word)}</span>' for tone, word in zip(tones, words)
    ) + '</div></div>'


def source_paths(station, names):
    return [PREFIX + station + '/' + name for name in names]


def today():
    sections = []
    companion = row('Tendy', 'Your inherited Day conversation · original history and scope', 'settled',
                    actions(button('Minimize', tone='ghost', icon_name='minimize2')),
                    leading='<button type="button" class="icon-press" aria-label="Open Tendy" title="Open Tendy" style="width:44px;height:44px">' + avatar(32, 'canonical') + '</button>')
    main = stack(
        heading('Today', 'Wed 7 Oct · 10:12 · Calendar · 5 workers', actions(button('Today commands', 'ghost', 'search'), button('Sync Day now', 'ghost', 'refresh-cw')), 'sun'),
        companion,
        tabs(['Plan', 'Reviews · 4', 'Later · 3'], 'Plan'),
        actions(button('Open board', 'quiet', 'square'), button('Plan with Day', 'quiet', 'arrow-up-right'), button('Add block', icon_name='plus')),
    )
    sections.append(section('01 · Today and its inherited companion', ['RegionActions', 'DaySectionNav', 'inheritedTendyRowsOf'], sample('Normal · planning belongs in Today', main) +
        sample('Narrow · the same identity and readable context', '<div class="phone">' + heading('Today', 'Wed 7 Oct · 10:12', glyph='sun') + companion + tabs(['Plan', 'Reviews · 4', 'Later · 3'], 'Plan') + actions(button('Open board', 'quiet', 'square', size='touch'), button('Add block', icon_name='plus', size='touch')) + '</div>'),
        note='The character marks the existing conversation once. Navigation keeps its history, draft and scope; no merged global persona is implied.'))

    goals = plate('Goals', row('One working station flow, end to end.', 'tend · agreed 09:05', buttons=actions(button('Edit Goal', 'ghost', 'pencil'))) +
        row('Keep source updates independent of the conversation.', 'agreed 09:30', buttons=actions(button('Edit Goal', 'ghost', 'pencil'))), count='2', controls=button('Add Goal', 'quiet', 'plus'))
    editor = stack(heading('Edit Goal', 'Original Goal · agreed 09:05'), field('Goal', 'Bring the Day station to life without losing my draft.'),
                   actions(button('Cancel', 'ghost'), button('Save', icon_name='check')))
    sections.append(section('02 · Goals, source updates and explicit editing', ['GoalLine', 'GoalsBoardView', 'GoalDialog'],
        sample('Source-owned Goal rows', goals) + sample('Editing · selected and focused', editor, 'The editor stages words locally; reading a newer source does not replace them.') +
        sample('Saving · readable pending state', stack(field('Goal', 'One working station flow, end to end.'), actions(button('Cancel', 'ghost'), button('Save', busy=True, icon_name='check')))) +
        sample('Refused · keep the person’s words', stack('<div class="invalid">' + field('Goal', 'This edited Goal is still here after the refusal.') + '</div>', '<p class="reason" role="alert">A Goal is one line of at most 200 characters, with nothing around it.</p>', actions(button('Cancel', 'ghost'), button('Save', icon_name='check'))),
               'The existing Save has a length bound. This specimen does not invent a stale-write guard.')))

    timeline = '<div class="timeline">' + ''.join([
        '<div class="time-row"><span class="time-label">09:00</span><div class="block selected"><strong>Bring the Day station to life</strong><p>09:00–11:30 · In progress · 1 of 3 tickets done</p>' + actions(button('Park', 'quiet', 'square', size='sm'), button('More', 'ghost', 'ellipsis', size='sm')) + '</div><div class="block worker"><strong>Day station read path</strong><p>2 workers · 1 needs you</p>' + state('needs you') + '</div></div>',
        '<div class="time-row"><span class="time-label">11:00</span><div class="block"><strong>Backlog intake</strong><p>Overlaps the selected block · project group</p></div><div class="block worker"><strong>Untangle the intake flow</strong><p>Working · 12m</p></div></div>',
        '<div class="time-row"><span class="time-label">13:00</span><div class="block"><strong>Close the loop</strong><p>Answer what came back · stop at useful</p></div><div class="block proposed"><strong>Review roadmap</strong><p>Proposed · fits after lunch</p>' + actions(button('Take', 'quiet', 'check', size='sm'), button('Review with Day', 'ghost', 'arrow-up-right', size='sm')) + '</div></div>',
        '<div class="time-row"><span class="time-label">16:00</span><div class="block"><strong>Wrap up</strong><p>1 to close · 1 on the back burner</p>' + actions(button('Review with Day', 'quiet', 'arrow-up-right', size='sm'), button('Good night', 'ghost', 'moon', size='sm')) + '</div></div>',
    ]) + '</div>'
    agenda = plate('Today', row('09:00–11:30 · Bring the Day station to life', 'In progress · 1 of 3 tickets done', 'working', chips=[('tend', 'sage')]) +
        row('11:00–13:00 · Backlog intake', 'Building · 1 worker · nothing asked', 'working') +
        row('13:00–15:00 · Close the loop', 'Answer what came back · flexible', 'resting'), controls=button('Add block', 'quiet', 'plus'))
    sections.append(section('03 · Compact agenda and full clock', ['HourRail', 'BlockBand', 'WorkerBand', 'GroupBand', 'Draft', 'Row'],
        sample('Composed timeline · your lane and the workers’ lane', timeline, full=True) +
        sample('Compact default', stack(agenda, plate('Full timeline', '', controls=button('Plan a block', 'ghost', 'plus')))) +
        sample('Plan time · selected empty span', stack(heading('Plan time', 'The span is explicit'), field('Name the block', 'Review roadmap'), columns(field('Starts', '13:00', kind='time'), field('Ends', '14:00', kind='time')), notice('This overlaps Close the loop.', tone='warning'), actions(button('Cancel', 'ghost'), button('Add block', icon_name='check')))),
        note='Solid work, selected geometry, overlapping groups and dashed proposals remain distinct. A quiet context hue supports the clock; status still has words.'))

    proposal = stack(heading('Proposed Goal', 'From Close the loop · why this helps'), field('Proposed Goal', 'Close the remaining renderer gaps.'),
        columns(select('Goal target', ['New Goal', 'One working station flow, end to end.'], 'New Goal'), select('Goal repository', ['No repository', 'tend'], 'tend')),
        select('Attach source block', ['Choose…', 'Attach to Close the loop', 'Leave the block as it stands'], 'Attach to Close the loop'),
        actions(button('Approve Goal', icon_name='check'), button('Dismiss', 'ghost', 'x')))
    sections.append(section('04 · Suggestions remain reviewable work', ['ProposalLine', 'GoalProposalLine', 'ProposedBand', 'NorthLine'],
        sample('Approve an authored suggestion', proposal) +
        sample('Approved Goal · ticket filing is a separate choice', stack(row('Close the remaining renderer gaps.', 'Approved · Goal created · source block attached', 'settled'), row('Suggested ticket', 'Renderer continuity checks', buttons=actions(button('Create ticket', 'quiet', 'plus'), button('Dismiss', 'ghost', 'x'))))) +
        sample('Filing · bounded pending and refusal', stack(row('Suggested ticket', 'Waiting for Backlog’s answer', 'working', actions(button('Create ticket', disabled=True, busy=True), button('Dismiss', 'ghost', disabled=True))), notice('Backlog could not file the ticket.', 'The approved Goal stays. Retry the ticket separately.', tone='lost', controls=button('Retry', 'quiet')))) +
        sample('Existing scoped North · editable in place', stack(row('Tend', 'Project · North', leading=icon('package')), field('The north for Tend', 'One working station flow, end to end.'), actions(button('Save', 'quiet', 'check'), button('Cancel', 'ghost'))),
               'Legacy scoped North remains a separate authored component from independent Goals.')))

    need_rows = (row('Review #3268', 'The reviewer asks which finding should go to the author.', 'needs you', actions(button('Read question', 'quiet', 'eye'), button('More', 'ghost', 'ellipsis')), tail='41m') +
        row('Review roadmap', 'Proposed by the Day review · it fits after lunch.', 'needs you', actions(button('Take', 'quiet', 'check'), button('More', 'ghost', 'ellipsis')), selected=True) +
        row('Calendar connection', 'Consent expired before completion.', 'broken', actions(button('Settings', 'quiet', 'settings'))))
    sections.append(section('05 · Needs you, choices and quiet interruptions', ['NeedsYouList', 'NeedGroup', 'NeedRow', 'AskAnswer', 'ContextMenu'],
        sample('Grouped attention · the specific work stays visible', plate('Needs you', plate('Pull Requests', need_rows, count='3', controls=button('More', 'ghost', 'ellipsis')), count='4')) +
        sample('A row’s menu · specific context, no broad authority', menu(['Talk to Tendy', 'Open the worker', {'separator': True}, 'Snooze · 1h', 'Snooze · tomorrow 08:00', {'label': 'Dismiss', 'tone': 'danger'}])) +
        sample('Question · choose or answer in your own words', stack(prose('Should I send the review findings to the author’s worker?'), option('A', 'Send the findings', 'The private findings go to the existing worker; no public review is posted.', selected=True), option('B', 'Leave it waiting', 'Keep the question and the current draft visible.'), field('Answer', 'Please include the reproduction steps.', multiline=True), actions(button('Answer', icon_name='send')))) +
        sample('Group press refused · one outcome per row', notice('One proposal could not be taken.', 'Review roadmap: its source changed. The other taken proposal remains applied.', tone='lost', controls=button('Review', 'quiet')))))

    catchup = plate('Catch up', row('Untangle the intake flow', 'Answered while away · provisional · the person can change it', 'settled', actions(button('Stands', 'quiet', 'check'), button('Change', 'ghost', 'pencil')), tail='13:22') +
        row('Decode the board stream', 'Workers verified the default · accepted', 'settled', actions(button('Show details', 'ghost', 'eye')), tail='13:35'), count='2', facts='AFK window · 13:00–13:45')
    sections.append(section('06 · Away, evening and handback', ['DoubledBand', 'MeetingPrompt', 'TonightPlate', 'WrapUpBand', 'CatchUpView', 'Corner'],
        sample('Present / away controls', stack(actions(switch('AFK', False), switch('Night', False)), notice('AFK since 13:00', 'Back ends this away window. Proposed per-session tending agreements remain separate.', tone='info', controls=button('Back', 'quiet', 'arrow-left')), plate('Tonight', row('Storage cleanup follow-ups', 'Waiting for a repository decision', 'needs you', actions(button('More', 'ghost', 'ellipsis'))), count='1'))) +
        sample('Catch up after an away window', catchup) +
        sample('Meeting countdown · human takeover remains explicit', stack(heading('Starting AFK', 'Daily refinement · in progress', glyph='clock'), '<div class="expiry"></div>', actions(button('Take over now', 'quiet', 'hand'), button('Not now', 'ghost', 'x')))) +
        sample('Wrap up · confirm consequences', stack(heading('Wrap up the day?', 'Unfinished work moves to Later; running workers keep running.'), actions(button('Cancel', 'ghost'), button('Wrap up', icon_name='sunset')), notice('Moved 2 blocks to Later.', tone='info', controls=button('Undo', 'quiet', 'rotate-ccw')))),
        note='AFK, work lifecycle and tending are distinct. No appearance change silently starts or renews coverage.'))

    log = plate('Log', tabs(['All 4', 'Answered', 'Held', 'Declined', 'Nothing needed'], 'All 4') +
        row('09:05 · North agreed', 'Tend · One working station flow, end to end.') +
        row('09:48 · Parked', 'Storage cleanup follow-ups') +
        row('13:22 · Answered while away', 'Checker: source revision matched the worker’s question.', buttons=actions(button('Show details', 'ghost', 'eye'))), count='4', controls=actions(button('Earlier day', 'ghost', 'chevron-left'), button('Later day', 'ghost', 'chevron-right', disabled=True)))
    sections.append(section('07 · Later, meetings and the day’s evidence', ['LaterPlate', 'LogPlate', 'LogLine', 'MeetingReviews', 'AllDayShelf'],
        sample('Later · existing work titles and useful next presses', plate('Later', row('Storage cleanup follow-ups', 'Project · 2 of 6 tickets done', buttons=actions(button('Plan', 'quiet', 'clock'), button('More', 'ghost', 'ellipsis'))) + row('A richer station layout', 'Parked 09:48 · its source is unavailable', 'broken', actions(button('More', 'ghost', 'ellipsis'))), count='3')) +
        sample('Log · attribution and day navigation', log) +
        sample('All-day facts and completed reviews', stack(plate('All day', row('Company planning day', 'Calendar · all day')), plate('Completed meetings', row('Daily refinement', '09:00–09:30 · classified meeting', buttons=actions(button('Review meeting', 'quiet', 'arrow-up-right'))) + row('Platform sync', '14:00–14:30 · transcript unavailable', buttons=actions(button('Review meeting', 'quiet', 'arrow-up-right', disabled=True)))))) +
        sample('Source unavailable · preserve useful facts', notice('Calendar could not refresh.', 'The last observed meeting stays visible. Ordinary planning is still available.', tone='lost', controls=button('Connect a calendar', 'quiet', 'clock')))))

    report = stack(heading('The day so far', 'Report · 7 Oct · Revision 3'), columns(notice('Workers · Fresh', 'Read 09:58', tone='info'), notice('Backlog · Stale', 'Last published 09:40', tone='warning')),
        field('Recap', 'The source-refresh proof is ready. One review still needs your decision.', multiline=True),
        plate('Proposed changes', stack(field('Ticket id', 'THE-4402'), field('Proposed status', 'In review'), field('Why', 'The implementation and its focused checks are complete.', multiline=True)), count='1'),
        actions(button('Save draft', 'quiet', 'check'), button('Discard changes', 'ghost', 'x'), button('Apply', icon_name='check', disabled=True)))
    sections.append(section('08 · Reports are editable proposals', ['ReportDraftView', 'SourceFreshness', 'ChangeEditor', 'DayReportApply'],
        sample('Unsaved report · save before applying', report, 'Nothing reaches Backlog until Apply. Unsaved edits are a different state from an admitted apply.') +
        sample('Results · applied, already applied, refused', stack(row('THE-4402', 'Moved to In review', 'reported'), row('THE-4398', 'The same change was already present.', 'settled'), notice('Refused · THE-4405', 'The ticket no longer accepts that status. Its report proposal remains inspectable.', tone='lost'))) +
        sample('Pending apply', notice('Waiting for Backlog.', 'Each proposed change will return its own outcome.', tone='info', controls=button('Apply', busy=True, disabled=True))) +
        sample('No changes', empty('No proposed ticket changes.', 'The recap can still be edited and saved.'))))

    settings = stack(tabs(['General', 'Calendars', 'Assistant'], 'Calendars'), heading('Calendars', 'Only checked calendars appear in Today.', button('Reload list', 'quiet', 'refresh-cw')), switch('Work calendar', True), switch('Personal calendar', False), switch('Team calendar · unavailable', True), actions(button('Connect Google Calendar', 'quiet', 'external-link')))
    reach = stack(heading('What the assistant may do', 'Existing scoped permissions stay inspectable.'),
        '<ul class="prose"><li>Read your day, your Goals, Backlog and every worker’s conversation.</li><li>Message a worker; each message is checked before it goes.</li><li>Propose changes to your day; you take or drop each one.</li><li>Stage a change to a station’s code; it lands only when you allow it.</li><li>Propose any other action for you to take, or call it directly once you switch it on below.</li></ul>',
        switch('Change your day', False, 'Cut, move and drop blocks, Later rows and Goals without asking.'),
        switch('Act in other stations', False, 'Press other stations’ actions inside Tend without asking.'),
        notice('Permission change refused.', 'The previous scope is still in force.', tone='lost'))
    sections.append(section('09 · Configuration, unavailable and empty states', ['DaySettings', 'CalendarPicker', 'AssistantReachPicker', 'EmptyState', 'Refusal'],
        sample('Calendar selection and connection', settings) + sample('Inherited capabilities and authored permission groups', reach) +
        sample('Initial read', '<div aria-busy="true"><div class="skeleton"></div><div class="skeleton short"></div><small>Reading Today…</small></div>') +
        sample('Empty Goals and unavailable binding', stack(empty('No Goals yet.', controls=actions(button('Add Goal', 'quiet', 'plus'))), notice('This station does not export board view “Goals”.', 'The binding and arrangement stay on the board.', tone='lost', controls=button('Retry view', 'quiet')))) +
        sample('Unsent settings changes', stack(tabs(['General', 'Calendars', 'Assistant'], 'General'), columns(field('Time zone', 'America/Argentina/Buenos_Aires'), field('Working hours', '09:00–17:00')), field('Wrap up', '17:00', kind='time'), actions(button('Cancel', 'ghost'), button('Save', icon_name='check')))) +
        sample('Expired consent · truthful next step', notice('This connection link expired.', 'Begin again to connect Google Calendar.', tone='warning', controls=button('Connect Google Calendar', 'quiet', 'external-link')))))
    night_ledger_link = '<a class="press quiet" href="21-night-results.html">' + icon('arrow-up-right') + 'Open last night</a>'
    retained_worker_link = '<a class="press quiet" href="12-workers.html#night-the-4792" aria-label="Open THE-4792 worker sess-ccce61ce-f49b">' + icon('arrow-up-right') + 'Open THE-4792 worker</a>'
    sections.append(section('10 · Proposed NIGHT integration · results before narrative', ['Last night entry · proposed', 'Feed-read status · proposed', 'Existing worker link'],
        sample('Proposed · ended Night before the 08:00 narrative', stack(
            heading('Last night', '00:19–07:00 · ended · 15 starts recorded', night_ledger_link, 'moon'),
            actions(chip('10 draft reports'), chip('4 waiting workers', 'amber'), chip('1 program request', 'amber')),
            notice('Narrative due at 08:00', 'The raw result ledger opens now. A due, generating or failed narrative must not block it.', tone='info'),
            '<p class="caption">Starts are not active-worker counts or successful outcomes. Four waiting workers do not mean four total questions.</p>'),
            'Proposed NIGHT-08 target. Counts describe the recorded Night case, not implemented UI behavior.') +
        sample('Proposed · unreadable feed with a retained exact worker', stack(
            notice('Worker feed unreadable', 'The recorded 2,158,959-byte feed exceeded the 1,048,576-byte reader. This is a read failure, not an empty healthy roster.', tone='lost'),
            row('THE-4792 · Harden Bound Impersonation Session Replacement', 'Existing cohort session · sess-ccce61ce-f49b', buttons=actions(retained_worker_link)),
            '<p class="caption">Last successful feed read: unavailable in retained evidence.</p>',
            actions(chip('Coverage unobserved', 'amber'), chip('No double refs, claims or grants recorded')),
            '<p class="caption">Historical per-tick dispatch reasons were not retained. Do not manufacture individual suppression receipts.</p>',
            actions(night_ledger_link)),
            'Proposed NIGHT-04/05/08 target: preserve known identity and navigation separately from failed projection.'),
        note='Proposed design additions from main eefa7d2aeb3896f1f9684e95c1262fbd8354da82, NIGHT-04/05/08/09. They are not claims that these runtime follow-ups are implemented.'))
    return write_board('11-today.html', 'Today · planning, review and continuity',
        'A complete authored planning surface translated into flat paper, quiet sage context and soft lavender controls. Goals, clock, questions and evidence keep their own meanings.',
        ''.join(sections), hue='sage', public_names=['RegionActions', 'Row', 'Plate', 'HourRail', 'TimeBand', 'Press', 'Refusal', 'Segmented', 'StateDot', 'Suggestion', 'Confirm', 'StationSettings'],
        source_paths=source_paths('day', ['tend.view.tsx', 'tendy-presentation.ts', 'presentation.ts', 'command-center.ts', 'day-home.tsx', 'day-dialogs.tsx', 'today-board.ts', 'calendar-picker.tsx', 'needs-you-view.tsx', 'catch-up-view.tsx', 'report-view.tsx', 'assistant-reach-view.tsx']))


def workers():
    sections = []
    roster = stack(heading('Workers', 'tend · 5 visible sessions', actions(button('New worker', icon_name='plus'), button('Group by', 'quiet', 'chevron-down')), 'users'),
        plate('Needs you', row('Day station read path', 'The worker asks which behavior to preserve.', 'needs you', actions(button('Read question', 'quiet', 'eye')), chips=['tend', 'feature/day'], leading=icon('circle-help')) +
            row('Decode the board stream', 'done · PR #3268 · your call', 'needs you', actions(button('Answer', 'quiet', 'send'))), count='2'),
        plate('Working', row('Untangle the intake flow', 'Building · source path verified', 'working', actions(button('Open beside', 'ghost', 'columns2'), button('More', 'ghost', 'ellipsis')), chips=['monorepo', 'feature/intake'], leading=icon('terminal')) +
            row('Regression review', 'Checks the same authored contract', 'working', chips=['tend'], indent=20), count='2'),
        plate('Idle', row('Storage cleanup follow-ups', 'Nothing said for 5d · clone kept', 'resting'), count='1', controls=button('Archive all 1', 'ghost', 'archive')))
    sections.append(section('01 · Work and session state stay readable', ['WorkersView', 'Row', 'StateDot', 'WorkerPlate'],
        sample('Normal roster · own work titles and compact facts', roster, full=True) +
        sample('Dense nested family', plate('Working', row('Renderer ownership cleanup', 'Parent session · tend', 'working', leading=icon('chevron-down')) + row('Source refresh', 'Independent child · 12m', 'working', indent=20) + row('Keyboard boundaries', 'Waiting on a question · 41m', 'needs you', indent=20), count='3')) +
        sample('Narrow · question first, actions below', '<div class="phone">' + heading('Workers', '2 need you', button('New worker', icon_name='plus', size='touch'), 'users') + row('Day station read path', 'Which behavior should remain unchanged?', 'needs you', actions(button('Read question', 'quiet', 'eye', size='touch')), chips=['tend', 'feature/day']) + '</div>')))

    folders = stack(actions(button('New folder', 'quiet', 'plus'), button('Sort · Manual', 'quiet', 'chevron-down')),
        plate('Renderer', row('Source refresh proof', 'tend · selected', 'working', selected=True, leading=icon('grip-vertical')) + row('Review navigation', 'tend · moving', 'resting', leading=icon('grip-vertical')), count='2', controls=button('Folder', 'ghost', 'ellipsis')),
        '<div class="drop-line"></div>', '<div class="ghost-row">' + row('Review navigation', 'Move to Platform', 'resting', leading=icon('grip-vertical')) + '</div>',
        plate('Platform', row('Unify the request surface', 'monorepo', 'working'), count='1'),
        plate('Unfiled', '', count='0', facts='Take out of its folder'))
    sections.append(section('02 · Group, sort and carry existing work', ['Plate', 'Grip', 'DropLine', 'CarryGhost', 'MenuButton'],
        sample('Folder move · destination and consequence', folders) +
        sample('Grouping and sort menus', columns(menu([{'label':'By folder','checked':True}, 'By state', 'By branch', 'By machine', 'No grouping']), menu([{'label':'Manual','checked':True}, 'Name', 'Newest', 'Last active', 'State']))) +
        sample('Folder name edit / folder menu', stack(field('Folder name', 'Renderer'), actions(button('Save', 'quiet', 'check'), button('Cancel', 'ghost')), menu(['Rename folder…', {'label':'Remove folder','tone':'danger'}])) ) +
        sample('Refused move · preserve the row', notice('The folder changed before the move completed.', 'The worker remains in its original folder.', tone='lost', controls=button('Try again', 'quiet')))))

    sections.append(section('03 · Selection, renaming and cleanup', ['Row', 'Selection', 'Banner', 'useSessionRename'],
        sample('Range selection with explicit bulk action', stack(actions(chip('2 selected', 'lavender'), button('Archive', 'quiet', 'archive'), button('Clear selection', 'ghost', 'x')), row('Source refresh proof', 'tend · feature/source', 'working', selected=True), row('Review navigation', 'tend · feature/nav', 'resting', selected=True))) +
        sample('Session rename · ordinary editable title', stack(field('Session name', 'Review navigation without losing drafts'), actions(button('Save session name', 'quiet', 'check'), button('Cancel rename', 'ghost', 'x')))) +
        sample('Failed start with no session', stack(actions(button('Clear failed (2)', 'quiet', 'x')), row('New renderer worker', 'The checkout could not be prepared.', 'failed', actions(button('Clear', 'quiet', 'x'))))) +
        sample('Cleanup failure is still visible', notice('Source refresh proof · clone cleanup failed.', 'The record remains recoverable; retry the same archive.', tone='lost', controls=button('Retry', 'quiet', 'refresh-cw')))))

    tidy = stack(heading('Tendy', 'Workers · 2 proposals to review', glyph='sparkles'),
        row('Review navigation', 'Fresh session · blank conversation in the same checkout and folder; the old session is archived and its clone kept.', 'resting',
            actions(button('Fresh session', 'quiet', 'refresh-cw'), button('Dismiss', 'ghost', 'x'))),
        '<p class="wordmark" style="font-size:23px">This conversation is getting long; keep its work and begin fresh.</p>',
        row('Storage cleanup follow-ups', 'Delete · archived record and clone, including local edits and unpushed commits.', 'resting',
            actions(button('Delete', 'danger', 'trash2'), button('Dismiss', 'ghost', 'x'))))
    sections.append(section('04 · Suggestions retain authorship and consequence', ['DaySuggestions', 'Row', 'Refusal'],
        sample('Human-reviewed tidy proposals', tidy, 'Visual translation of the existing Day suggests family. Tendy is the primary identity; Workers is secondary context.') +
        sample('Admitted proposal / refusal', stack(row('Review navigation', 'Fresh session · existing clone stays', 'working', actions(button('Fresh session', 'quiet', busy=True), button('Dismiss', 'ghost', 'x'))), notice('Could not archive the original session.', 'The current conversation and the proposal remain visible.', tone='lost')))))

    draft = stack(heading('New worker', 'A draft you can finish while the session prepares.', glyph='plus'),
        columns(select('Workspace', ['Fresh clone of main', 'No checkout'], 'Fresh clone of main'), select('Repository', ['tend', 'monorepo'], 'tend')),
        actions(button('Discard draft', 'ghost', 'trash2')),
        human('Verify the source refresh and keep the original history.'),
        composer('Also check the hidden-tab navigation case.', detail='Agent choice known · model name unavailable'))
    sections.append(section('05 · New worker and first-message continuity', ['NewWorkerDesk', 'DraftBar', 'IntakeChoice', 'Composer', 'UserTurn', 'ProgramMark'],
        sample('Prepared / preparing · workspace choices stay useful', draft) +
        sample('No checkout and a refused handoff', stack(select('Workspace', ['Fresh clone of main', 'No checkout'], 'No checkout'), composer('Keep these unsent instructions.'), notice('The first message could not be admitted.', 'Your words stay in the draft.', tone='lost'), actions(button('Keep draft and open Worker', 'quiet', 'arrow-up-right'), button('Discard draft', 'ghost', 'trash2')))) +
        sample('Pending first turn', stack(human('Review the actual authored contract.', 'You · sending'), state('working'), composer('', detail='Model not known yet · Effort not known yet'))) +
        sample('Empty roster / setup', stack(empty('No workers yet', controls=actions(button('New worker', icon_name='plus'))), notice('Add a repository and your GitHub login to delegate.', tone='info', controls=button('Configure', 'quiet', 'settings'))))))

    chat = stack(heading('Day station read path', 'Pairing · local · tend / feature/day', actions(state('needs you'), button('Open a region', 'ghost', 'plus'), button('Close desk', 'ghost', 'x'))),
        tabs(['Files', 'Board', 'Chat'], 'Chat'),
        agent('The source refreshed correctly. Should I leave the older draft untouched?', 'This worker · original conversation'),
        option('A', 'Keep the draft', 'Preserve the person’s unsent words.', True), option('B', 'Ask first', 'Leave the draft in place and wait for direction.'),
        composer('Keep the unsent draft, and document the source revision.'))
    done = stack(heading('done · PR #3268 · your call', 'The source refresh and the scoped regression checks pass.'),
        actions(button('Babysit #3268 here', icon_name='eye')),
        '<p class="caption">Babysit keeps this session on #3268, compacted and moved into Pull Requests.</p>')
    sections.append(section('06 · Conversation, questions and handback', ['WorkerChatAsk', 'DoneAsk', 'Conversation', 'AskAnswer'],
        sample('A specific question in its existing conversation', chat) + sample('Completion is a handback', done) +
        sample('Board door states', menu(['Open the board · B', 'Open the board · B — a drawing is waiting', 'Bring the board back · B', 'Tuck the board · B', {'label':'No whiteboard here','disabled':True,'reason':'The shell lent this desk none.'}])) +
        sample('Moved session / partial restoration', stack(empty('This session is no longer on the board', controls=actions(button('Close desk', 'quiet'))), notice('The desk you left did not all come back.', 'A file region was unavailable. Chat and the board remain.', controls=button('Dismiss', 'ghost', 'x'))))))

    files = stack(tabs(['Files · draft', 'Board', 'Chat'], 'Files · draft'),
        heading('tend / feature/day', 'src/renderer/navigation.ts · modified', actions(chip('Unsaved', 'amber'), button('Save', icon_name='check'), button('Discard', 'ghost'))),
        columns(stack(row('src', buttons=actions(button('Collapse', 'ghost', 'chevron-down')), leading=icon('folder-open')), row('renderer', leading=icon('folder-open'), indent=16), row('navigation.ts', 'M · modified', selected=True, leading=icon('file-text'), indent=32), row('views.ts', 'A · added', leading=icon('file-text'), indent=32), row('README.md', leading=icon('file-text'))),
            codeblock('export function openSession(id: string) {\n  return stage.open(sessionKey(id));\n}\n\n// The unsent composer belongs to the session.\nconst preserveDraft = true;')),
        actions(button('Find in file', 'ghost', 'search'), button('Read as prose', 'ghost', 'eye'), button('Show the file tree', 'ghost', 'panel-left'), button('Add this file to the board', 'quiet', 'square')))
    sections.append(section('07 · A working desk with real code geometry', ['WorkerDesk', 'RegionRow', 'FileTree', 'FileEditor', 'FileDoor'],
        sample('Files and editable source · monospace remains monospace', files, full=True) +
        sample('Finder · file / symbol / content', stack(field('Find a file or folder, # a symbol, > words…', '#openSession'), row('openSession', 'src/renderer/navigation.ts · line 42', selected=True, leading=icon('type')), row('sessionKey', 'src/kit/session-key.ts · line 8', leading=icon('type')), '<p class="caption">letters find files · # symbols · &gt; words · → in · ← up · ↵ opens</p>')) +
        sample('Find in file and change marks', stack(field('Find in file', 'openSession'), actions(chip('2 of 4'), button('Next match', 'ghost', 'chevron-down'), button('Close find', 'ghost', 'x')), row('navigation.ts', 'M · modified · staged'), row('view.tsx', 'R · renamed · was region.tsx'), row('old.ts', 'D · deleted'), row('merge.ts', 'C · in conflict')))))

    sections.append(section('08 · Saved-file conflicts and evidence attachments', ['FileEditor', 'FileCueBody', 'DeskAttachment', 'Banner'],
        sample('Conflict · keep or deliberately reload', stack(notice('The saved file changed.', 'The open draft remains. Save is unavailable until you resolve the conflict.', tone='lost'), field('Source draft', 'const preserveDraft = true;', multiline=True), actions(button('Save', disabled=True), button('Reload saved', 'danger', 'refresh-cw')))) +
        sample('Agent reveal cue with provenance', stack(notice('The agent points at navigation.ts.', 'Observed revision 9f03c6b · lines 42–48', tone='info', controls=actions(button('Reveal', 'quiet', 'arrow-up-right'), button('Dismiss cue', 'ghost', 'x'))), codeblock('42  export function openSession(id: string) {\n43    return stage.open(sessionKey(id));\n44  }'), chip('Agent supplied revision 9f03c6b'))) +
        sample('Attachment rides with the next message', stack(row('navigation.ts · lines 42–48', 'local · tend / feature/day · observed revision 9f03c6b', buttons=actions(button('Remove attachment', 'ghost', 'x')), leading=icon('paperclip')), '<p class="caption">rides with your next message</p>', composer('Check these lines against the original draft.'))) +
        sample('Unavailable files / recovery', stack(empty('This Worker has no Files to pair on.'), notice('Could not open navigation.ts.', 'The requested path is still known.', tone='lost', controls=actions(button('Retry file', 'quiet'), button('Browse workspace files', 'ghost')))))))

    tool = '<div class="trace"><header>' + icon('terminal') + '<strong>Command</strong><span class="spacer"></span>' + state('settled') + '</header><div class="body">' + codeblock('bun test renderer/navigation.test.ts\n\n11 pass · 0 fail') + actions(button('Show complete output', 'ghost', 'chevron-down')) + '</div></div>'
    terminal = '<pre class="terminal"><span class="ansi-blue">tend / feature/day</span>\n$ bun test renderer/navigation.test.ts\n<span class="ansi-green">✓ preserves the unsent draft</span>\n<span class="ansi-green">✓ hidden view does not take focus</span>\n11 pass · 0 fail\n$ <span aria-hidden="true">▌</span></pre>'
    sections.append(section('09 · Tool output, terminal and long-text limits', ['PiConversationToolBody', 'Diff', 'FileCueBody', 'FileEditor'],
        sample('Structured command output and source diff', stack(tool, '<pre class="code"><span class="diff-remove">- openSession(id, { compose: suggestion });</span>\n<span class="diff-add">+ openSession(id);</span></pre>')) +
        sample('Terminal geometry is unchanged', terminal, 'Fixed-width terminal text, ANSI cues and prompt spacing remain native geometry, not a decorative card treatment.') +
        sample('Long question wraps instead of hiding its subject', row('Preserve the inherited conversation across two different navigation locations and one unavailable source', 'The complete question and the exact worker context remain readable in its desk.', 'needs you', actions(button('Read question', 'quiet', 'eye')))) +
        sample('Initial read / no file results', stack('<div aria-busy="true"><div class="skeleton"></div><div class="skeleton short"></div><small>Reading workers…</small></div>', empty('No matches', 'Browse folders when the index does not include every file.', actions(button('Browse folders', 'quiet', 'folder')))))))
    results_link = '<a class="press quiet" href="21-night-results.html">' + icon('arrow-up-right') + 'Open Night results</a>'
    sections.append(section('10 · Proposed NIGHT integration · lifecycle is not outcome', ['Outcome groups · proposed', 'Attributed decision · proposed', 'Retained session identity'],
        sample('Proposed · settled session, unanswered work', '<div id="night-the-4792">' + stack(
            heading('THE-4792 · Harden Bound Impersonation Session Replacement', 'sess-ccce61ce-f49b · original Worker'),
            actions(state('Session settled', 'neutral'), state('Awaiting your decision', 'amber')),
            prose('Four questions remain on this Worker. Its recommendations are worker evidence, not Brian’s approval.'),
            notice('Decision owner: Brian', 'The implemented double can act as Brian only within its existing scoped mandate and issuer-reviewed path. Human-only cases remain with Brian.', tone='info'),
            actions(results_link)) + '</div>',
            'NIGHT-06/09/12: preserve the implemented double; do not create a new reviewer definition.') +
        sample('Proposed · cohort outcome groups keep their units', stack(
            plate('Awaiting your decision',
                row('THE-4792', '4 questions · consolidation and security decisions') +
                row('THE-4560', 'Waiting on the same coupled-work decision') +
                row('THE-4769', 'Waiting on a scoped design/security decision') +
                row('THE-4822', 'Waiting on scope/security decisions'),
                count='4 workers'),
            '<p class="caption">The total question count across all four workers is not established by this evidence.</p>',
            actions(results_link)),
            'The grouping is an outcome target, not a relabeling of every inactive conversation as Done.') +
        sample('Proposed · a draft report is useful evidence, not completion', stack(
            heading('THE-4562 · End Bound Impersonation Auth Flows', 'sess-50cb3b0e-6d86 · original Worker'),
            actions(state('Session inactive', 'neutral'), state('Draft reported', 'neutral'), chip('Draft PR #3818', 'ochre')),
            prose('The worker reported a build, test evidence and residual gaps. The audit did not independently rerun those tests. The PR is open, draft, unmerged and has no auto-merge.'),
            actions(results_link)),
            'NIGHT-08/09: reported output, observed PR state and user decision remain separate.') +
        sample('Proposed · returned result and unknown outcome are distinct', stack(
            row('sess-47d94ee5-25fb · returned supervised result', 'The Pi child reported after an early rest notice.', buttons=actions(state('Returned', 'neutral'))),
            row('Inactive conversation', 'No explicit work outcome is established by inactivity alone.', buttons=actions(state('Outcome unknown', 'neutral'))),
            notice('Current feed or connection unavailable', 'Keep the last observed facts and known session links. Do not turn failed observation into a current success or no-coverage claim.', tone='warning'),
            actions(results_link)),
            'NIGHT-03/04/09 target: terminal lifecycle, report receipt and work outcome require separate facts.'),
        note='Proposed design additions from main eefa7d2aeb3896f1f9684e95c1262fbd8354da82. NIGHT-03/04/06/08/09/12 remain scoped follow-up work, not runtime claims.'))
    return write_board('12-workers.html', 'Workers · visible work and a place to pair',
        'Lavender context, readable work titles and precise handback. Dense rows, questions, files, boards and conversation keep their original structure and ownership.',
        ''.join(sections), hue='lavender', public_names=['Row', 'Plate', 'Banner', 'CarryGhost', 'DropLine', 'Grip', 'Composer', 'UserTurn', 'ProgramMark', 'RegionRow', 'FileEditor', 'StateWord'],
        source_paths=source_paths('workers', ['tend.view.tsx', 'view-model-rows.ts', 'view-model.ts', 'day-suggestions.tsx', 'intake.tsx', 'new-worker.tsx', 'desk.tsx', 'desk/worker-desk.tsx', 'desk/desk-file-tree.tsx', 'desk/desk-file-door.tsx', 'desk/desk-cue-renderer.tsx', 'conversation-pi.tsx']))


def prs():
    sections = []
    overview = stack(heading('Pull Requests', 'example-org/tend · 8 open · read just now', actions(button('Filters · 2', 'quiet', 'search'), button('Refresh', 'ghost', 'refresh-cw')), 'git-pull-request'),
        actions(switch('Review', True), switch('Fix', False), chip('Author · @brian'), chip('Status · Needs you')),
        plate('Needs you', row('#3268 · Preserve conversation continuity', 'Your call · review held · @reviewer', 'needs you', actions(button('Answer', 'quiet', 'send'), button('More', 'ghost', 'ellipsis')), tail='41m') +
              row('#3270 · Source views on existing boards', 'CI failed · @brian', 'broken', actions(button('Fix', 'quiet', 'wrench')), selected=True), count='2'),
        plate('Working', row('#3269 · Improve the file cue', 'Fixer running · @brian', 'working', actions(button('Stop', 'ghost', 'square'))), count='1'))
    sections.append(section('01 · Repository, mode rails and focused work', ['PrsView', 'ModeRail', 'PrFilters', 'Plate'],
        sample('Composed overview · what waits and what is running', overview, full=True) +
        sample('Narrow · metadata and press remain together', '<div class="phone">' + heading('Pull Requests', 'tend · 2 need you', glyph='git-pull-request') + actions(button('Filters', 'quiet', 'search', size='touch'), switch('Review', True), switch('Fix', False)) + row('#3268 · Preserve conversation continuity', 'Review held · @reviewer · 41m', 'needs you', actions(button('Answer', 'quiet', 'send', size='touch'))) + '</div>') +
        sample('Filtered breadcrumb and budget', stack(tabs(['Pull Requests', 'Filtered view'], 'Filtered view'), actions(chip('PR · #3268'), chip('Author · @brian')), notice('GitHub budget spent.', 'Next read 10:30. Last observed PR facts remain on the page.', controls=button('Refresh', 'quiet', 'refresh-cw'))))))

    stack_rows = (row('#3270 · Source views on existing boards', 'feature/live-view → main · yours', 'broken', actions(button('Fix', 'quiet', 'wrench')), leading=icon('git-branch')) +
        row('#3271 · Keep focus through source refresh', 'Lands after #3270', 'working', actions(button('Review', 'quiet', 'eye')), indent=20, selected=True) +
        row('#3272 · Add the named Goals component', 'Lands after #3271 · draft', 'resting', actions(button('Mark ready', 'quiet', 'git-pull-request')), indent=40))
    sections.append(section('02 · PR rows, stacks and landing gates', ['Line', 'FoldChip', 'LandingBar', 'LandingLegend', 'PrAuthor'],
        sample('A stack keeps branch order visible', stack(plate('Yours', stack_rows, count='3'), gates(('bad','warn','none','none'), ('2 failed','Pending','Required','Held')))) +
        sample('Dense row · no hidden consequence', stack(row('#3269 · Improve the file cue', '@brian · feature/cue → main · 12m', 'working', actions(button('Push', 'quiet', 'send'), button('More', 'ghost', 'ellipsis'))), gates(('','warn','','none'), ('Green','Required','Current','Not ready')))) +
        sample('Later and Muted keep their own meanings', stack(plate('Later', row('#3259 · Improve the sidebar', 'With its author · waiting for head changes', 'resting'), count='2', facts='1 waiting · 1 with their author'), plate('Muted', row('#3233 · Revisit launch defaults', 'Yours remain muted until you unmute.', 'resting', actions(button('Unmute', 'quiet'))), count='1'))) +
        sample('Pending action and refused transition', stack(row('#3270 · Source views on existing boards', 'Pending until the fixer starts.', 'working', actions(button('Fix', busy=True, disabled=True))), notice('The PR head changed before the action started.', 'The current PR and its previous evidence stay visible.', tone='lost')))))

    filters = stack(field('Search pull requests…', 'author brian'), menu([{'label':'@brian','checked':True,'reason':'Author'}, {'label':'Needs you','checked':True,'reason':'Status'}, {'label':'#3268 Preserve conversation continuity','reason':'Pull request'}, {'separator':True}, 'Show matching PRs', 'Clear filters']))
    sections.append(section('03 · Search and filter choices are inspectable', ['PrFilters', 'prCommandCenter', 'StationSearchRow'],
        sample('Filter pull requests · checked facets and results', filters) +
        sample('No matches / clear the filter', stack(field('Search pull requests…', 'no-such-branch'), empty('No pull requests match these filters', 'The repository remains selected.', actions(button('Clear filters', 'quiet', 'x'))))) +
        sample('Author chip and long metadata', row('#3268 · Preserve the draft while the source publishes another complete snapshot', '@brian · feature/preserve-long-authored-navigation-name → main', 'needs you', actions(button('Show PRs by brian', 'ghost', 'users')))) +
        sample('Initial read / refresh refused', stack('<div aria-busy="true"><div class="skeleton"></div><div class="skeleton short"></div><small>Reading pull requests…</small></div>', notice('Could not refresh Pull Requests.', 'The last read remains visible.', tone='lost', controls=button('Retry', 'quiet', 'refresh-cw'))))))

    detail = stack(heading('#3270 · Source views on existing boards', 'Yours · 1 of 3 · feature/live-view → main', actions(button('Open beside', 'ghost', 'columns2'), button('More', 'ghost', 'ellipsis'))),
        row('Author', '@brian · 18m', leading=icon('users')), plate('Stack', row('#3270 · Source views on existing boards', selected=True) + row('#3271 · Keep focus through source refresh', indent=20)),
        plate('Next', row('Fix the failing checks', 'then review · then merge', 'broken', actions(button('Fix', icon_name='wrench')))),
        gates(('bad','warn','none','none'), ('2 failed','Pending','Required','Held')),
        row('CI', 'navigation.spec failed · 2 failed · 18 passed', 'broken'), row('Review', 'A reviewer still needs to approve.', 'needs you'), row('Rebase', 'Branch is current.', 'settled'),
        actions(switch('Auto merge', False)))
    sections.append(section('04 · The next useful press, not a hidden workflow', ['PrDesk', 'DeskCrumb', 'PlainSide', 'NextCard', 'WorkerCard', 'Gates', 'AutoMergeSwitch'],
        sample('PR details and four explicit gates', detail, full=True) +
        sample('Working fixer handback', stack(row('Fix', 'The fixer has commits ready to push.', 'needs you', actions(button('Push', icon_name='send'))), row('Merge', 'Auto merge off; nothing merges from this screen until chosen.'), switch('Auto merge', False))) +
        sample('A PR belonging to another author', stack(row('#3264 · Review the station contract', '@teammate · fix/contract → main', 'resting', actions(button('Review', icon_name='eye'))), composer('Check the changed ownership path before posting a verdict.', action='Review')))))

    review = stack(heading('Draft', 'at head 9f03c6b', chip('Request changes', 'red')),
        prose('The returned session can disappear before it reaches the view. The opening should settle with a truthful reason.'),
        row('1', 'Use one publication deadline across unrelated source updates.', leading=icon('list')),
        row('2', 'A hidden tab must not take focus after a late answer.', leading=icon('list')),
        actions(button('Post', icon_name='send'), button('Discard', 'ghost', 'x')))
    sections.append(section('05 · Review text remains reviewable', ['DraftCard', 'ReviewBody', 'Diff', 'Suggestion'],
        sample('Public review draft with verdict and numbered findings', review) +
        sample('Private self-review · destination is explicit', stack(heading('Self-review', 'What the author’s worker would read', chip('Approve', 'green')), prose('The scoped checks pass. Preserve the original conversation and keep the action guarded.'), actions(button('Send to worker', icon_name='send'), button('Discard', 'ghost', 'x')))) +
        sample('Posting / refused', stack(row('Posting the review', 'At the observed PR head', 'working', actions(button('Post', busy=True, disabled=True))), notice('The review could not be posted.', 'The draft and findings remain here.', tone='lost'))) +
        sample('Draft the rest of a stack?', notice('Draft the 2 PRs stacked on #3270 too?', 'Each descendant remains a separate PR.', tone='info', controls=actions(button('Draft all', 'quiet', 'git-pull-request'), button('Dismiss', 'ghost', 'x'))))))

    decision = stack(state('needs you'), heading('Your call · review held', 'The draft is ready; CI is still running.'),
        prose('Post the review now or leave it held until the current checks finish.'),
        option('A', 'Post the review now', 'Posts Request changes at the observed head on GitHub, as drafted.', True),
        option('B', 'Leave it held', 'Nothing is posted; it stays here until you choose.'),
        option('C', 'Discard the draft', 'Nothing is posted; the draft is gone.'),
        actions(button('See it on the board', 'quiet', 'square')))
    sections.append(section('06 · A decision keeps its evidence and consequence', ['DecisionRail', 'OptionCard', 'AnswerField', 'TimeLeft', 'StateWord'],
        sample('Held review · selected choice', decision) +
        sample('Admitted choice · short Undo window', stack(option('A', 'Push the fix', 'The fixer pushes its commits to feature/live-view.', True), option('B', 'Leave it held', 'Nothing is pushed.', faded=True), notice('Pushing the fix', tone='info', controls=button('Undo', 'quiet', 'rotate-ccw')), '<div class="expiry"></div>')) +
        sample('Worker question · own words remain an option', stack(heading('Your call · the worker asks', 'Should the old source view remain compatible?'), option('A', 'Keep the compatible view', 'Show its current facts while the newer bundle is admitted.'), field('Answer for PR 3268', 'Keep the last compatible version; show its unavailable reason.', multiline=True), actions(button('Answer and resume', icon_name='send')))) +
        sample('Stale decision / refused answer', stack(notice('The PR head changed after this draft.', 'Read the new facts before choosing.', tone='warning'), field('Answer for PR 3268', 'Keep this answer even if admission is refused.', multiline=True), '<p class="reason" role="alert">The worker’s question is no longer current.</p>', actions(button('Answer and resume', icon_name='send'))))))

    desk = stack(heading('#3268 · Preserve conversation continuity', 'Your call · review held'),
        actions(chip('head 9f03c6b'), chip('held for · CI pending', 'amber'), chip('live · updated 10:11')),
        gates(('warn','','','none'), ('Running','Approved','Current','Held')),
        actions(chip('No conflicts with main', 'green'), chip('Merge queue · not queued')),
        tabs(['Board', 'Your call and conversation'], 'Your call and conversation'),
        columns('<div class="chart-zone"><div class="shape">Source update</div><span>→</span><div class="shape selected">Preserve draft</div><p class="caption">The existing PR-owned drawing stays beside its review.</p></div>',
            stack(heading('Your call', 'The exact PR and observed head'), prose('The current draft answers the ownership question.'), agent('The existing history and scoped tools remain unchanged.', 'Review worker · PR #3268'), composer('Keep the return target bounded.'))))
    sections.append(section('07 · A desk holds work, evidence and conversation together', ['PrRegions', 'RegionRow', 'PrStrip', 'Boards', 'Conversation'],
        sample('Composed PR desk · resizable board and conversation', desk, full=True) +
        sample('Checks unavailable / queue removed', stack(notice('Checks unavailable', 'Tried 10:12 · last good 10:03 · the last observed gates remain.', tone='warning'), row('Merge queue', 'Removed · required check failed', 'broken'), row('Conflicts', 'Conflicts with main', 'broken'))) +
        sample('Board ownership is unavailable', stack(empty('The worker’s conversation is gone, and its board with it'), empty('No worker on this PR yet, so no board')))))

    sections.append(section('08 · Meaningful menus and dangerous consequences', ['VerbPress', 'MenuButton', 'CloseConfirm', 'Switch'],
        sample('Existing PR menu', menu(['Fix', 'Review', 'Convert to draft', 'Mute', 'Copy PR number', 'Open on GitHub', {'separator':True}, {'label':'Cancel land','tone':'danger'}, {'label':'Close pull request','tone':'danger'}])) +
        sample('Close without merging · the consequence stays visible', stack(heading('Close #3268 without merging?', ''), prose('GitHub closes it unmerged. Its branch and commits stay, and it can be reopened on GitHub.'), actions(button('Cancel', 'ghost'), button('Close pull request', 'danger', 'x')))) +
        sample('Mute / unmute is separate from pending attention', stack(row('#3233 · Revisit launch defaults', 'Muted · yours stay muted until you unmute.', 'resting', actions(button('Unmute', 'quiet'))), notice('A pending question still needs you.', 'Muting the PR does not erase its review or question.', tone='info'))) +
        sample('Unavailable press has a reason', stack(row('#3268 · Preserve conversation continuity', 'No current worker can push this change.', 'resting', actions(button('Push', 'quiet', 'send', disabled=True))), '<small>The current lane does not provide a push action.</small>'))))

    sections.append(section('09 · Finished, empty and long-work variants', ['Plate', 'EmptyState', 'Banner', 'Row'],
        sample('Landed · keep the outcome until deliberately cleared', plate('Landed', row('#3258 · Preserve the station’s own board', 'Merged · cleanup complete', 'settled', actions(button('Clear', 'quiet', 'x'))), count='1')) +
        sample('Your drafts', plate('Your drafts', row('#3272 · Add the named Goals component', 'Draft · waiting for your next pass', 'resting', actions(button('Mark ready for review', 'quiet', 'git-pull-request'))), count='1')) +
        sample('No open work', empty('No pull requests', 'The repository and mode choices remain visible.')) +
        sample('Long finding and a stopped worker', stack(prose('The reproduction involves two navigation locations, a delayed publication and an unsent draft whose original author is still the person. Keep the full observation readable instead of clipping the deciding fact.'), row('Review worker', 'Stopped · current draft remains', 'resting', actions(button('Review', 'quiet', 'eye')))))))
    return write_board('13-prs.html', 'Pull Requests · gates, evidence and your call',
        'Quiet ochre context supports PR identity; semantic gate words, review drafts and the person’s decision stay distinct. The new surface keeps branch and code evidence precise.',
        ''.join(sections), hue='ochre', public_names=['Plate', 'LandingBar', 'LandingLegend', 'OptionCard', 'TimeLeft', 'Row', 'RegionRow', 'Banner', 'Suggestion', 'Switch', 'Confirm'],
        source_paths=source_paths('prs', ['tend.view.tsx', 'region.tsx', 'line.tsx', 'PrFilters.tsx', 'pr-command-center.ts', 'presentation.ts', 'desk.tsx', 'held.tsx', 'strip.tsx', 'regions.tsx', 'verbs.tsx', 'view.ts']))


def backlog():
    sections = []
    overview = stack(heading('Backlog', 'Tracker · 12 tickets · read just now', actions(button('Filters', 'quiet', 'search'), button('New ticket', icon_name='plus'), button('By project', 'ghost', 'package')), 'list'),
        actions(switch('Spec', True), switch('Start', False), chip('Me'), chip('Current cycle'), chip('In progress'), chip('✓ default')),
        plate('Now', row('THE-4402 · Bring the Day station to life', 'Tend · spec drafted · needs your review', 'needs you', actions(button('Post', 'quiet', 'send')), chips=[('High','rose')], selected=True) +
              row('THE-4398 · Untangle the intake flow', 'Backlog intake · builder running', 'working', actions(button('Open', 'quiet', 'arrow-up-right'))), count='2'),
        plate('Next', row('THE-4405 · Decode the board stream', 'Tend · no spec', 'resting', actions(button('Spec', 'quiet', 'pencil')), chips=['Medium']), count='3', facts='1 specced · 2 no spec'))
    sections.append(section('01 · Prioritized work and explicit lanes', ['BacklogView', 'ModeRail', 'FilterReadout', 'Plate'],
        sample('A composed Backlog page', overview, full=True) +
        sample('Narrow · ticket, state and press remain connected', '<div class="phone">' + heading('Backlog', 'Tracker · 12 tickets', button('Filters', 'quiet', 'search', size='touch'), 'list') + tabs(['Now', 'Next', 'Later'], 'Now') + row('THE-4402 · Bring the Day station to life', 'High · Tend · spec drafted', 'needs you', actions(button('Post', 'quiet', 'send', size='touch'), button('More', 'ghost', 'ellipsis', size='touch'))) + '</div>') +
        sample('Edited filter readout', actions(chip('Me'), chip('Current cycle'), chip('Tend'), '<span class="muted">or</span>', chip('Unassigned'), chip('+2'), state('edited'), '<small>12 listed · fast</small>'))))

    dense = '<table class="matrix"><thead><tr><th></th><th>ID</th><th>Title</th><th>Project</th><th>Status</th><th>Age</th><th></th></tr></thead><tbody>' + ''.join([
        '<tr><td>' + icon('grip-vertical') + '</td><td class="mono">THE-4402</td><td>Bring the Day station to life ' + chip('#3268','rose') + '</td><td>Tend</td><td>' + state('needs you') + '</td><td class="mono">41m</td><td>' + button('Post','quiet','send',size='sm') + '</td></tr>',
        '<tr><td>' + icon('grip-vertical') + '</td><td class="mono">THE-4398</td><td>Untangle the intake flow</td><td>Backlog intake</td><td>' + state('working') + '</td><td class="mono">12m</td><td>' + button('Open','quiet','arrow-up-right',size='sm') + '</td></tr>',
        '<tr><td>' + icon('grip-vertical') + '</td><td class="mono">THE-4405</td><td>Decode the board stream</td><td>Tend</td><td>No spec</td><td class="mono">2h</td><td>' + button('Spec','quiet','pencil',size='sm') + '</td></tr>',
    ]) + '</tbody></table>'
    sections.append(section('02 · Ticket rows, priorities and nesting', ['Line', 'PhoneLine', 'ColumnHeaders', 'PriorityGlyph', 'RefChip', 'FoldChip'],
        sample('Dense view · code and identifiers keep their geometry', dense, full=True) +
        sample('Selected parent with independently useful children', plate('Now', row('THE-4402 · Bring the Day station to life', '2 inside · 1 building', 'needs you', selected=True, leading=icon('chevron-down')) + row('THE-4403 · Preserve the view identity', 'Spec ready', 'needs you', actions(button('Post','quiet','send')), indent=20) + row('THE-4404 · Verify renderer focus', 'Builder running', 'working', indent=20), count='3')) +
        sample('Priority is a labeled fact, not identity color', actions(chip('Urgent','amber'), chip('High','rose'), chip('Medium'), chip('Low'), chip('None')))))

    sections.append(section('03 · Status, priority and carrying a ticket', ['Grip', 'DropLine', 'CarryGhost', 'CommandCenterItem'],
        sample('Move intent and destination', stack(plate('Now', row('THE-4402 · Bring the Day station to life', 'High · current work', 'needs you')), '<div class="drop-line"></div>', '<div class="ghost-row">' + row('THE-4405 · Decode the board stream', 'Move to Next · Medium priority', 'resting', leading=icon('grip-vertical')) + '</div>', plate('Next', row('THE-4401 · Agree on the smallest useful scope', 'Specced · ready to start', 'settled'), count='2'))) +
        sample('The same operations remain in a menu', menu(['Move to Now', {'label':'Move to Next','checked':True}, 'Move to Later', {'separator':True}, 'Priority up · High', 'Priority down · Low', 'Not now', 'Open beside', 'Open in Linear', 'Copy id'])) +
        sample('Keyboard geometry stays native', '<div class="inline"><kbd>↑</kbd><kbd>↓</kbd><span>move</span><kbd>1</kbd><span>now</span><kbd>2</kbd><span>next</span><kbd>3</kbd><span>later</span><kbd>0</kbd><span>not now</span><kbd>↵</kbd><span>open</span><kbd>⌘↑</kbd><kbd>⌘↓</kbd><span>priority</span></div>') +
        sample('Refused move retains the ticket', notice('The ticket could not move to Next.', 'Its current status and priority remain on the page.', tone='lost', controls=button('Review ticket','quiet','arrow-up-right')))))

    filters = stack(heading('Backlog filters', 'Choices apply immediately; saving the default is separate.'),
        columns(select('Assignee', ['Me','Anyone','Unassigned','A teammate'], 'Me'), select('Cycle', ['Current','Next','Previous','No cycle'], 'Current')),
        columns(select('Status', ['In progress','In review','Prioritized','Backlog','Triage','Done'], 'In progress'), select('Project', ['Tend','Backlog intake','No project'], 'Tend')),
        actions(button('Save as default','quiet','check'), button('Reset filters','ghost','rotate-ccw')))
    sections.append(section('04 · Filters and discovery', ['backlogCommandCenter', 'FilterReadout', 'StationSearchRow'],
        sample('Facet choices and default state', filters) +
        sample('Command center result groups', stack(field('Filter · a ticket · a verb…', '4402'), menu([{'label':'THE-4402 Bring the Day station to life','reason':'Needs you · spec drafted'}, {'label':'Post','reason':'This ticket'}, {'label':'Priority up · Urgent','reason':'High → Urgent'}, {'separator':True}, 'Refresh', 'Fold Later', 'Jump to THE-4402']))) +
        sample('No matching work', empty('No tickets under this filter', 'Keep the active clauses visible so the person can broaden the search.', actions(button('Filters','quiet','search')))) +
        sample('Pending refresh with last-known rows', stack('<div aria-busy="true"><div class="skeleton"></div><div class="skeleton short"></div></div>', notice('Backlog could not refresh.', 'Previously observed tickets remain inspectable.', tone='lost', controls=button('Retry','quiet','refresh-cw'))))))

    detail = stack(heading('Backlog › THE-4402', 'Now · 1 of 2', actions(state('needs you'), button('Open beside','ghost','columns2'), button('More','ghost','ellipsis'))),
        '<h3>Bring the Day station to life</h3>', actions(chip('Priority · High'), chip('Project · Tend'), chip('Status · In progress'), chip('Cycle · Current'), chip('Assignee · Me')),
        plate('Next', row('Spec drafted', 'The worker prepared the description; you choose whether to post it.', 'needs you', actions(button('Post',icon_name='send')))),
        plate('Spec drafted', stack(prose('Preserve the inherited conversation. Keep Goals updates independent of local editing and prove the existing action’s durable effect.'), actions(button('Post',icon_name='send'), button('Discard','ghost','x')))),
        plate('Sub-issues', row('THE-4403 · Preserve the view identity', 'Builder running', 'working', actions(button('Open','quiet','arrow-up-right'))) + row('THE-4404 · Verify renderer focus', 'No spec', 'resting', actions(button('Spec','quiet','pencil'))), count='2 · 1 building', controls=button('Split','ghost','columns2')))
    sections.append(section('05 · Ticket detail makes the next choice legible', ['TicketDesk', 'NextCard', 'DraftCards', 'SubIssues', 'MarkdownPreview'],
        sample('Composed ticket, proposal and child work', detail, full=True) +
        sample('Pending builder / unavailable lead', stack(row('THE-4398 · Untangle the intake flow', 'Pending until the builder starts.', 'working', actions(button('Start',busy=True,disabled=True))), notice('A required repository is missing.', 'The source ticket stays visible.', controls=button('More','quiet','ellipsis')))) +
        sample('Long description remains prose', stack(heading('Ticket', 'Open in Linear', button('Open in Linear','ghost','external-link')), prose('Source refresh is observation. Editing is the person’s local work. The implementation must retain the exact editor and draft while an independently published Goal arrives, without changing the board’s arrangement or sending a prompt to an agent.')))))

    sections.append(section('06 · Posted specs, changes and proposal families', ['SpecCard', 'DraftCard', 'ProposalWords', 'VerbPress'],
        sample('Changed since the posted spec', stack(heading('Spec', 'Posted to Linear 41m ago', chip('changed since','amber')), prose('Preserve the existing Day conversation and its scoped tools.'), actions(button('Spec stands','quiet','check')), '<p class="caption">The person can say that the existing spec covers the change.</p>')) +
        sample('Comment proposal', stack(heading('Proposes a comment', '', chip('comment')), prose('The renderer proof passes. One source-unavailable state is still being checked.'), actions(button('Post',icon_name='send'), button('Discard','ghost','x')))) +
        sample('Ticket/update proposals remain reviewable data', stack(heading('Proposes tickets', '', chip('create')), row('Preserve input identity', 'Proposed independent child ticket'), row('Verify missing-source recovery', 'Proposed independent child ticket'), actions(button('Post',icon_name='send'), button('Discard','ghost','x')))) +
        sample('No spec / refused post', stack(empty('Nothing posted yet — Spec writes one.', controls=actions(button('Spec','quiet','pencil'))), notice('The draft could not be posted.', 'Keep the proposal and its original ticket context.', tone='lost', controls=button('Post','quiet','send'))))))

    crew = actions(chip('spec · Running · here','rose'), chip('builder · Building · Workers','lavender'), chip('reviewer · #3268 · Pull Requests','ochre'))
    sections.append(section('07 · Crew, conversation and first instructions', ['CrewStrip', 'Conversation', 'FirstMessage', 'AskAnswer'],
        sample('The ticket’s existing crew and spec conversation', stack(heading('THE-4402 · Spec conversation', 'Owned by Backlog; builder and reviewer remain separate.'), crew, human('Keep the source updates independent of editing.'), agent('The spec draft includes the behavior and the independent persistence check.', 'Spec worker · THE-4402'), composer('Please make the missing-source behavior explicit.'))) +
        sample('Before a spec worker exists', stack(actions(chip('spec · none yet'), chip('builder · none yet'), chip('reviewer · no PR yet')), field('Say what you want done on THE-4405', 'Spec the smallest useful decoder change.', multiline=True), actions(button('Attach','ghost','paperclip',disabled=True), button('Spec',icon_name='pencil')))) +
        sample('A worker question belongs beside its ticket', stack(heading('Next · the worker asks', 'Which source should establish the completion evidence?'), option('A','Use the authored test','Name the behavior and keep the test outcome visible.',True), field('Answer','Use the real daemon proof as well.',multiline=True), actions(button('Answer',icon_name='send')))) +
        sample('Gone worker / stopped build', stack(notice('The spec worker is no longer on the board.', 'Spec starts a new one; the posted spec stays with this ticket.', tone='info', controls=button('Spec','quiet','pencil')), row('Builder', 'Resting · Workers', 'resting', actions(button('Open','quiet','arrow-up-right')))))))

    refinement = stack(heading('Daily refinement · Wed 7 Oct · 11:00', 'Project preparation and reviewable proposals', actions(chip('Read after the meeting','rose'), button('Presenter board','quiet','square'))),
        plate('Tend', row('THE-4402 · Bring the Day station to life', 'You · 1 outstanding question', buttons=actions(chip('Specced','green'), chip('Update proposed','amber'), button('Open','ghost','arrow-up-right'))) +
              row('THE-4405 · Decode the board stream', 'Blocked by THE-4402', buttons=actions(chip('No spec'), chip('Split proposed','amber'), button('Open','ghost','arrow-up-right'))), count='2', controls=button('Talk to the Tend agent','ghost','message-circle'), facts='1 specced · 1 no spec · 2 proposed'),
        plate('Backlog intake', row('THE-4398 · Untangle the intake flow', 'Assigned to teammate', buttons=actions(chip('Speccing','amber'), button('Open','ghost','arrow-up-right'))), count='1', facts='1 speccing'))
    sections.append(section('08 · Project refinement is a composed workflow view', ['RefinementDesk', 'ProjectPlate', 'TicketLine', 'Chip'],
        sample('Meeting preparation by project', refinement, full=True) +
        sample('Proposal and spec states', actions(chip('No spec'),chip('Speccing','amber'),chip('Specced','green'),chip('Spec ready','amber'),chip('Split proposed','amber'),chip('Move proposed','amber'),chip('Reassign proposed','amber'),chip('Update proposed','amber'),chip('Comment proposed','amber'),chip('Tickets proposed','amber'))) +
        sample('No meeting prep / unavailable agent', stack(notice('By project · no refinement prep stands.', 'Day reminds you before the meeting; you choose the projects there.', tone='info'), plate('No project', row('THE-4406 · Clarify the next action', 'No project assigned', buttons=actions(chip('No spec'))), count='1', controls=button('Talk to the project agent','ghost','message-circle',disabled=True))))))

    sections.append(section('09 · Later, Not now and unavailable ownership', ['Plate', 'EmptyState', 'Banner', 'TicketDesk'],
        sample('Later and Not now are different', stack(plate('Later', row('THE-4266 · Retire Planner', 'Low · 2 of 6 tickets done', 'resting', actions(button('Spec','quiet','pencil'))), count='1', facts='0 specced · 1 no spec'), plate('Not now', row('THE-4300 · Revisit the launch defaults', 'Off the page until you unmute it.', 'resting', actions(button('Unmute','quiet'))), count='1'))) +
        sample('Missing ticket / missing session', stack(empty('THE-4402 is not on the page', controls=actions(button('Back to the board','quiet','arrow-left'))), empty('This worker is no longer on the board', controls=actions(button('Back to the board','quiet','arrow-left'))))) +
        sample('New ticket admission refused', notice('The new ticket conversation could not start.', 'The Backlog page and the current filter are unchanged.', tone='lost', controls=button('New ticket','quiet','plus'))) +
        sample('Pending source state versus a local draft', stack(row('THE-4402 · Bring the Day station to life', 'Pending spec worker', 'working'), field('Unsent instructions', 'Keep the prior scope and the existing posted spec.', multiline=True), '<small>The pending work and the person’s unsent text remain separately visible.</small>'))))
    return write_board('14-backlog.html', 'Backlog · tickets, specs and deliberate handoffs',
        'Rose context keeps ticket identity recognizable while priorities, proposals, crews and project preparation remain readable facts. The person’s next choice stays explicit.',
        ''.join(sections), hue='rose', public_names=['Plate','Row','Chip','StateDot','Grip','DropLine','CarryGhost','MarkdownPreview','RegionActions','MenuButton','Press','EmptyState'],
        source_paths=source_paths('backlog', ['tend.view.tsx','region.tsx','line.tsx','presentation.ts','command-center.ts','marks.tsx','desk.tsx','verbs.tsx','refinement-desk.tsx','refinement-view.ts']))


def main():
    (ROOT / 'screens').mkdir(exist_ok=True)
    if '--night-integration-only' in sys.argv:
        previous = json.loads((ROOT / 'station-primary.json').read_text())
        updated = {board['filename']: board for board in [today(), workers()]}
        boards = [updated.get(board['filename'], board) for board in previous['boards']]
    else:
        boards = [today(), workers(), prs(), backlog()]
    metadata = {
        'kind': 'station-design-canvases',
        'application_code_changed': False,
        'scope': ['Today', 'Workers', 'Pull Requests', 'Backlog'],
        'boards': boards,
        'night_source_commit': 'eefa7d2aeb3896f1f9684e95c1262fbd8354da82',
        'night_additions': 'Proposed design integration; not implemented NIGHT runtime outcomes.',
    }
    (ROOT / 'station-primary.json').write_text(json.dumps(metadata, indent=2) + '\n')
    print(json.dumps(metadata, indent=2))


if __name__ == '__main__':
    main()
