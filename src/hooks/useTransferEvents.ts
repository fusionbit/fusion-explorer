import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useTransferStore } from '../store/transferStore';

interface ProgressPayload {
  file_name: string;
  loaded: number;
  total: number;
}

export function useTransferEvents() {
  const { updateTransfer } = useTransferStore();

  useEffect(() => {
    // We map file_name to transfer id loosely. 
    // In a more robust implementation, we should pass the transfer_id to Rust and back.
    // For now, we update all transfers that match the file name.

    const unlistenUpload = listen<ProgressPayload>('upload-progress', (event) => {
      const { file_name, loaded, total } = event.payload;
      
      const transfers = useTransferStore.getState().transfers;
      const matchingTransfer = Object.values(transfers).find(
        t => t.fileName === file_name && t.type === 'upload' && t.status !== 'completed'
      );

      if (matchingTransfer) {
        updateTransfer(matchingTransfer.id, {
          loaded,
          total,
          status: loaded === total ? 'completed' : 'in_progress'
        });
      }
    });

    const unlistenDownload = listen<ProgressPayload>('download-progress', (event) => {
      const { file_name, loaded, total } = event.payload;
      
      const transfers = useTransferStore.getState().transfers;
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
      unlistenUpload.then(f => f());
      unlistenDownload.then(f => f());
    };
  }, [updateTransfer]);
}
