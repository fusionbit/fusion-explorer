import { useDownloadProgressStore } from "../../store/downloadProgressStore";
import { invoke } from "@tauri-apps/api/core";
import { X, ChevronDown, ChevronUp, CheckCircle2, FileArchive } from "lucide-react";

export function DownloadProgressPanel() {
  const { status, totalFiles, processedFiles, currentFile, isMinimized, dismiss, toggleMinimized } =
    useDownloadProgressStore();

  if (status === "idle") return null;

  const isDone = status === "done";
  const isPreparing = status === "preparing";
  const isActive = status === "preparing" || status === "zipping";

  const handleDismiss = async () => {
    if (isActive) {
      await invoke("cancel_download").catch(() => {});
    }
    dismiss();
  };

  return (
    <div className="pointer-events-auto w-80 max-w-full shrink-0 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
        <span className="font-semibold text-sm text-gray-900">
          {isDone ? "Download complete" : "Preparing download"}
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={toggleMinimized}
            className="p-1 rounded hover:bg-gray-100 text-gray-500 transition-colors"
            title={isMinimized ? "Expand" : "Minimize"}
          >
            {isMinimized ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>
          <button
            onClick={handleDismiss}
            className="p-1 rounded hover:bg-gray-100 text-gray-500 transition-colors"
            title={isActive ? "Cancel download" : "Close"}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      {!isMinimized && (
        <div className="px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="shrink-0">
              <FileArchive className="w-5 h-5 text-gray-400" />
            </div>

            <div className="flex-1 min-w-0">
              {isDone ? (
                <p className="text-sm text-gray-700 truncate">
                  Saved as <span className="font-medium">download.zip</span>
                </p>
              ) : isPreparing ? (
                <p className="text-sm text-gray-600">Scanning folders…</p>
              ) : (
                <p className="text-sm text-gray-700">
                  Zipping{" "}
                  <span className="font-medium">{processedFiles}</span>
                  {totalFiles > 0 && (
                    <> of <span className="font-medium">{totalFiles}</span></>
                  )}{" "}
                  {totalFiles === 1 ? "file" : "files"}
                </p>
              )}

              {!isDone && !isPreparing && totalFiles > 0 && (
                <div className="mt-1.5 w-full bg-gray-100 rounded-full h-1">
                  <div
                    className="bg-blue-500 h-1 rounded-full transition-all duration-300"
                    style={{ width: `${Math.round((processedFiles / totalFiles) * 100)}%` }}
                  />
                </div>
              )}

              {!isDone && !isPreparing && currentFile && (
                <p className="text-xs text-gray-400 truncate mt-1" title={currentFile}>
                  {currentFile}
                </p>
              )}
            </div>

            {/* Status icon */}
            <div className="shrink-0">
              {isDone ? (
                <CheckCircle2 className="w-5 h-5 text-green-500" />
              ) : (
                <svg
                  className="w-5 h-5 text-gray-300 animate-spin"
                  viewBox="0 0 24 24"
                  fill="none"
                >
                  <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
                  <path
                    d="M12 2a10 10 0 0 1 10 10"
                    stroke="#3b82f6"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                </svg>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
