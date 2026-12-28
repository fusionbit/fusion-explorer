import { create } from 'zustand';

export interface TransferItem {
  id: string;
  fileName: string;
  type: 'upload' | 'download' | 'copy' | 'move' | 'clone';
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  loaded: number;
  total: number;
  error?: string;
  detail?: string;
  timestamp: number;
}

interface TransferState {
  transfers: Record<string, TransferItem>;
  isQueueOpen: boolean;

  addTransfers: (transfers: Omit<TransferItem, 'id' | 'timestamp' | 'loaded' | 'status'>[]) => string[];
  updateTransfer: (id: string, updates: Partial<TransferItem>) => void;
  removeTransfer: (id: string) => void;
  clearCompleted: () => void;
  toggleQueue: () => void;
  setQueueOpen: (isOpen: boolean) => void;
}

export const useTransferStore = create<TransferState>((set) => ({
  transfers: {},
  isQueueOpen: false,

  addTransfers: (transfers) => {
    if (transfers.length === 0) return [];

    const timestamp = Date.now();
    const newTransfers: Record<string, TransferItem> = {};
    for (const transfer of transfers) {
      const id = crypto.randomUUID();
      newTransfers[id] = { ...transfer, id, timestamp, loaded: 0, status: 'pending' };
    }

    set((state) => ({
      transfers: { ...state.transfers, ...newTransfers },
      isQueueOpen: true,
    }));

    return Object.keys(newTransfers);
  },

  updateTransfer: (id, updates) => {
    set((state) => {
      const item = state.transfers[id];
      if (!item) return state;

      return {
        transfers: {
          ...state.transfers,
          [id]: { ...item, ...updates }
        }
      };
    });
  },

  removeTransfer: (id) => {
    set((state) => {
      const newTransfers = { ...state.transfers };
      delete newTransfers[id];
      return { transfers: newTransfers };
    });
  },

  clearCompleted: () => {
    set((state) => {
      const newTransfers = { ...state.transfers };
      Object.keys(newTransfers).forEach(id => {
        if (newTransfers[id].status === 'completed' || newTransfers[id].status === 'failed') {
          delete newTransfers[id];
        }
      });
      return { transfers: newTransfers };
    });
  },

  toggleQueue: () => set((state) => ({ isQueueOpen: !state.isQueueOpen })),

  setQueueOpen: (isQueueOpen) => set({ isQueueOpen }),
}));
