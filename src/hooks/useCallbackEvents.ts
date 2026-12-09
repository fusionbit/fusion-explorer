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
    let active = true;
    const stack = document.createElement('div');
    stack.className = 'pointer-events-none fixed right-4 top-16 z-50 flex max-w-[calc(100%-2rem)] flex-col items-end gap-2';
    document.body.appendChild(stack);
    const timers = new Set<ReturnType<typeof setTimeout>>();

    const unlisten = listen<CallbackEventPayload>('callback-complete', (event) => {
      if (!active) return;

      const { file_name, success, status_code, error_message } = event.payload;
      const toast = document.createElement('div');
      toast.className = `max-w-full break-words rounded-lg border px-4 py-3 text-xs shadow-lg sm:max-w-md ${
        success ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'
      }`;
      toast.setAttribute('role', success ? 'status' : 'alert');

      const title = document.createElement('p');
      title.className = 'text-sm font-medium';
      title.textContent = success ? 'Callback Successful' : 'Callback Failed';
      const summary = document.createElement('p');
      summary.textContent = status_code ? `${file_name} · HTTP ${status_code}` : file_name;
      toast.append(title, summary);

      if (error_message) {
        const details = document.createElement('p');
        details.className = 'mt-1 line-clamp-2';
        details.textContent = error_message;
        details.title = error_message;
        toast.appendChild(details);
      }
      stack.appendChild(toast);

      const timer = setTimeout(() => {
        toast.remove();
        timers.delete(timer);
      }, success ? 4000 : 6000);
      timers.add(timer);
    }).catch((err) => {
      console.error('Could not register the callback notification listener:', err);
    });

    return () => {
      active = false;
      timers.forEach((timer) => clearTimeout(timer));
      stack.remove();
      void unlisten.then((stop) => stop?.());
    };
  }, []);
}
