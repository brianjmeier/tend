/** The one conversion every on-screen board distance (reach, slop, snap and
 * handle size) uses: screen pixels expressed in board units at zoom (BD-10). */
export const screenToBoard = (px: number, scale: number): number => px / scale
