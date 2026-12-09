import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useTransferStore } from '../store/transferStore';
import { useDownloadProgressStore } from '../store/downloadProgressStore';

interface ProgressPayload {
  file_name: string;
  loaded: number;
  total: number;
}

export function useTransferEvents() {
  useEffect(() => {
    const unlistenDownload = listen<ProgressPayload>('download-progress', (event) => {
      const { file_name, loaded, total } = event.payload;

      const dlStore = useDownloadProgressStore.getState();

      if (file_name === 'archive.zip' && loaded === total) {
        dlStore.finishDownload();
        setTimeout(() => {
          if (useDownloadProgressStore.getState().status === 'done') {
            useDownloadProgressStore.getState().dismiss();
          }
        }, 4000);
      } else if (dlStore.status === 'preparing' || dlStore.status === 'zipping') {
        dlStore.updateProgress(Number(loaded) + 1, Number(total), file_name);
      }

      const { transfers, updateTransfer } = useTransferStore.getState();
      const matchingTransfer = Object.values(transfers).find(
        t => t.fileName === file_name && t.type === 'download' && t.status !== 'completed'
      );

      if (matchingTransfer) {
        updateTransfer(matchingTransfer.id, {
          loaded,
          total,
          status: loaded === total ? 'completed' : 'in_progress'
        });
      }
    });

    return () => {
      unlistenDownload.then(f => f());
    };
  }, []);
}
