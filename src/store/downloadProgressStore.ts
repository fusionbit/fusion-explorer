import { create } from 'zustand';

export type ZipDownloadStatus = 'idle' | 'preparing' | 'zipping' | 'done';

interface DownloadProgressState {
  status: ZipDownloadStatus;
  totalFiles: number;
  processedFiles: number;
  currentFile: string;
  isMinimized: boolean;

  startDownload: () => void;
  updateProgress: (processedFiles: number, totalFiles: number, currentFile: string) => void;
  finishDownload: () => void;
  dismiss: () => void;
  toggleMinimized: () => void;
}

export const useDownloadProgressStore = create<DownloadProgressState>((set) => ({
  status: 'idle',
  totalFiles: 0,
  processedFiles: 0,
  currentFile: '',
  isMinimized: false,

  startDownload: () => set({
    status: 'preparing',
    totalFiles: 0,
    processedFiles: 0,
    currentFile: '',
    isMinimized: false,
  }),

  updateProgress: (processedFiles, totalFiles, currentFile) => set({
    status: 'zipping',
    processedFiles,
    totalFiles,
    currentFile,
  }),

  finishDownload: () => set({ status: 'done' }),

  dismiss: () => set({ status: 'idle' }),

  toggleMinimized: () => set((state) => ({ isMinimized: !state.isMinimized })),
}));
