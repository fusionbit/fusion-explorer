import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { useExplorerStore } from "../store/explorerStore";
import { useCredentialStore } from "../store/credentialStore";

interface DragDropPayload {
  paths: string[];
  position: { x: number; y: number };
}

export function useDragDropUpload() {
  const { selectedBucket, currentPrefix, setIsLoading, setError, setObjects } = useExplorerStore();
  const { credentials } = useCredentialStore();
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    const unlistenEnter = listen("tauri://drag-enter", () => {
      if (useExplorerStore.getState().selectedBucket) {
        setIsDragging(true);
      }
    });

    const unlistenLeave = listen("tauri://drag-leave", () => {
      setIsDragging(false);
    });

    const unlistenDrop = listen<DragDropPayload>("tauri://drag-drop", async (event) => {
      setIsDragging(false);
      
      const { selectedBucket, currentPrefix } = useExplorerStore.getState();
      if (!selectedBucket) return;

      const paths = event.payload.paths;
      if (!paths || paths.length === 0) return;

      // Small delay to ensure state update
      setIsLoading(true);

      try {
        const region = credentials && 'region' in credentials ? credentials.region : 'us-east-1';
        
        for (const filePath of paths) {
          await invoke("upload_file", {
            bucket: selectedBucket,
            prefix: currentPrefix,
            filePath,
            region,
          });
        }

        // Refresh objects
        const newObjects = await invoke('list_objects', {
          bucket: selectedBucket,
          prefix: currentPrefix
        });
        setObjects(newObjects as any);

      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsLoading(false);
      }
    });

    return () => {
      unlistenEnter.then(f => f());
      unlistenLeave.then(f => f());
      unlistenDrop.then(f => f());
    };
  }, [selectedBucket, currentPrefix, setIsLoading, setError, setObjects]);

  return { isDragging };
}
