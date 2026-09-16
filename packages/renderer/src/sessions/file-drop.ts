/**
 * Files dragged over a surface: whether the drop target stands, and the
 * handlers that keep it honest. Enter and leave fire for every child the
 * pointer crosses, so the target counts them rather than trusting the last.
 */

import { useRef, useState, type DragEvent } from "react"

const isCarryingFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes("Files")

export function useFileDrop(onFiles: (files: Iterable<File>) => void): {
  readonly isDraggingFiles: boolean
  readonly dropHandlers: {
    readonly onDragEnter: (event: DragEvent) => void
    readonly onDragOver: (event: DragEvent) => void
    readonly onDragLeave: (event: DragEvent) => void
    readonly onDrop: (event: DragEvent) => void
  }
} {
  const depth = useRef(0)
  const [isDraggingFiles, setDraggingFiles] = useState(false)
  const settle = () => {
    depth.current = 0
    setDraggingFiles(false)
  }
  return {
    isDraggingFiles,
    dropHandlers: {
      onDragEnter: (event) => {
        if (!isCarryingFiles(event)) return
        event.preventDefault()
        depth.current += 1
        setDraggingFiles(true)
      },
      onDragOver: (event) => {
        if (!isCarryingFiles(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = "copy"
      },
      onDragLeave: (event) => {
        if (!isCarryingFiles(event)) return
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setDraggingFiles(false)
      },
      onDrop: (event) => {
        if (!isCarryingFiles(event)) return
        event.preventDefault()
        settle()
        onFiles(event.dataTransfer.files)
      },
    },
  }
}
