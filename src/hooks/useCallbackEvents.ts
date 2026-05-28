import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';

interface CallbackEventPayload {
  file_name: string;
  success: boolean;
  status_code?: number;
  error_message?: string;
}

export function useCallbackEvents() {
  useEffect(() => {
    const unlisten = listen<CallbackEventPayload>('callback-complete', (event) => {
      const { file_name, success, status_code, error_message } = event.payload;

      if (success) {
        // Show success toast
        const toast = document.createElement('div');
        toast.className = 'fixed bottom-4 right-4 z-50 px-4 py-3 bg-green-50 border border-green-200 rounded-lg shadow-lg flex items-center gap-3 animate-in fade-in slide-in-from-bottom-2';
        toast.innerHTML = `
          <div class="w-8 h-8 rounded-full bg-green-100 flex items-center justify-center shrink-0">
            <svg class="w-4 h-4 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path>
            </svg>
          </div>
          <div>
            <p class="text-sm font-medium text-green-900">Callback Successful</p>
            <p class="text-xs text-green-700">${file_name} - HTTP ${status_code || 200}</p>
          </div>
        `;
        document.body.appendChild(toast);
        
        setTimeout(() => {
          toast.classList.add('animate-out', 'fade-out');
          setTimeout(() => toast.remove(), 200);
        }, 4000);
      } else {
        // Show error toast
        const toast = document.createElement('div');
        toast.className = 'fixed bottom-4 right-4 z-50 px-4 py-3 bg-red-50 border border-red-200 rounded-lg shadow-lg flex items-start gap-3 animate-in fade-in slide-in-from-bottom-2 max-w-md';
        toast.innerHTML = `
          <div class="w-8 h-8 rounded-full bg-red-100 flex items-center justify-center shrink-0 mt-0.5">
            <svg class="w-4 h-4 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
            </svg>
          </div>
          <div class="flex-1 min-w-0">
            <p class="text-sm font-medium text-red-900">Callback Failed</p>
            <p class="text-xs text-red-700 mt-0.5">${file_name}</p>
            ${error_message ? `<p class="text-xs text-red-600 mt-1 truncate" title="${error_message}">${error_message}</p>` : ''}
          </div>
        `;
        document.body.appendChild(toast);
        
        setTimeout(() => {
          toast.classList.add('animate-out', 'fade-out');
          setTimeout(() => toast.remove(), 200);
        }, 6000);
      }
    });

    return () => {
      unlisten.then(f => f());
    };
  }, []);
}
