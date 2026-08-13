import {
  ActionButton,
  EmptyState,
  SessionList,
  Stack,
  type RegionProps,
} from "tend/ui"

export default function ShellsView({ sessions, dispatch }: RegionProps) {
  return (
    <Stack>
      <ActionButton action="open-shell" dispatch={dispatch}>
        Open shell
      </ActionButton>
      {sessions.length === 0 ? (
        <EmptyState>No shell sessions.</EmptyState>
      ) : (
        <SessionList />
      )}
    </Stack>
  )
}
