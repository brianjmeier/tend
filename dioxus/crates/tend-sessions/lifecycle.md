# Session lifecycle

Drawn from `tend_sessions::TABLE`; `the_lifecycle_diagram_in_the_docs_is_drawn_from_the_table` fails
when this copy is stale. A pair the diagram does not show is refused, and nothing moves an archived
session.

```mermaid
stateDiagram-v2
    [*] --> Resting: spawn
    Resting --> Working: TurnStarted
    HandedOff --> Working: TurnStarted
    Working --> Resting: TurnEnded
    Stalled --> Resting: TurnEnded
    Working --> Stalled: Stalled
    Stalled --> Stalled: Stalled
    Stalled --> Working: Spoke
    Resting --> HandedOff: HandedOff
    Working --> HandedOff: HandedOff
    Stalled --> HandedOff: HandedOff
    Resting --> StoppedByDaemon: DaemonStopped
    Working --> StoppedByDaemon: DaemonStopped
    Stalled --> StoppedByDaemon: DaemonStopped
    HandedOff --> StoppedByDaemon: DaemonStopped
    StoppedByDaemon --> Resting: Revived
    StoppedByDaemon --> HandedOff: Revived
    StoppedByDaemon --> Working: TurnStarted
    Resting --> Archived: Ended
    Working --> Archived: Ended
    Stalled --> Archived: Ended
    HandedOff --> Archived: Ended
    StoppedByDaemon --> Archived: Ended
    Archived --> [*]: sweep
```
