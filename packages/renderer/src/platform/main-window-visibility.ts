export const MAIN_WINDOW_VISIBILITY_EVENT =
  "tend://main-window-visibility"

export interface MainWindowVisibilityPort {
  readonly subscribe: (
    listener: (visible: boolean) => void,
  ) => Promise<() => void>
  readonly getVisible: () => Promise<boolean>
}
