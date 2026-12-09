import { useEffect, useState } from "react";
import { listen, TauriEvent } from "@tauri-apps/api/event";
import { useExplorerStore } from "../store/explorerStore";
import { useCredentialStore } from "../store/credentialStore";
import { uploadFiles } from "../lib/uploadFiles";

interface DragDropPayload {
  paths: string[];
  position: { x: number; y: number };
}

export function useDragDropUpload() {
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    let active = true;
    const listeners = [
      listen(TauriEvent.DRAG_ENTER, () => {
        if (active && useExplorerStore.getState().selectedBucket) setIsDragging(true);
      }),
      listen(TauriEvent.DRAG_LEAVE, () => {
        if (active) setIsDragging(false);
      }),
      listen<DragDropPayload>(TauriEvent.DRAG_DROP, ({ payload }) => {
        if (!active) return;
        setIsDragging(false);

        const { selectedBucket, currentPrefix } = useExplorerStore.getState();
        const { credentials } = useCredentialStore.getState();
        if (!selectedBucket) return;

        uploadFiles(payload.paths, { bucket: selectedBucket, prefix: currentPrefix, credentials })
          .catch((err) => console.error("Could not start the dropped uploads:", err));
      }),
    ].map((listener) => listener.catch((err) => {
      console.error("Could not register a file drop listener:", err);
    }));

    return () => {
      active = false;
      listeners.forEach((listener) => { void listener.then((unlisten) => unlisten?.()); });
    };
  }, []);

  return { isDragging };
}
