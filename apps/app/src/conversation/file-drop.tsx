import { useRef, useState, type DragEvent } from "react";

import { Icon } from "../kit/icons";

const isCarryingFiles = (event: DragEvent): boolean =>
  event.dataTransfer.types.includes("Files");

export type DropHandlers = {
  readonly onDragEnter: (event: DragEvent) => void;
  readonly onDragOver: (event: DragEvent) => void;
  readonly onDragLeave: (event: DragEvent) => void;
  readonly onDrop: (event: DragEvent) => void;
};

export const useFileDrop = (
  onFiles: (files: readonly File[]) => void,
): {
  readonly isDraggingFiles: boolean;
  readonly dropHandlers: DropHandlers;
} => {
  const depth = useRef(0);
  const [isDraggingFiles, setDraggingFiles] = useState(false);
  return {
    isDraggingFiles,
    dropHandlers: {
      onDragEnter: (event) => {
        if (!isCarryingFiles(event)) return;
        event.preventDefault();
        depth.current += 1;
        setDraggingFiles(true);
      },
      onDragOver: (event) => {
        if (!isCarryingFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      },
      onDragLeave: (event) => {
        if (!isCarryingFiles(event)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDraggingFiles(false);
      },
      onDrop: (event) => {
        if (!isCarryingFiles(event)) return;
        event.preventDefault();
        depth.current = 0;
        setDraggingFiles(false);
        onFiles([...event.dataTransfer.files]);
      },
    },
  };
};

export function DropTarget() {
  return (
    <div
      data-file-drop=""
      aria-hidden="true"
      className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center gap-2 rounded-card border border-accent bg-surface/95 text-ui font-medium text-accent-text"
    >
      <Icon name="paperclip" size={16} />
      Drop to attach
    </div>
  );
}
