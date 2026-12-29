import { useTransferStore } from "../../store/transferStore";
import { Button } from "../ui/button";
import { formatBytes } from "../../utils/formatters";
import { X, Upload, Download, CheckCircle2, AlertCircle, Clock, Loader2 } from "lucide-react";
import { Progress } from "../ui/progress";

const transferStatus = {
  upload: { pending: "Queued", in_progress: "Uploading…", completed: "Uploaded", failed: "Upload failed" },
  copy: { pending: "Queued", in_progress: "Copying…", completed: "Copied", failed: "Copy completed with errors" },
  move: { pending: "Queued", in_progress: "Moving…", completed: "Moved", failed: "Move completed with errors" },
  clone: { pending: "Queued", in_progress: "Cloning…", completed: "Cloned", failed: "Clone completed with errors" },
  download: { pending: "Queued", in_progress: "Downloading…", completed: "Downloaded", failed: "Download failed" },
};

export function TransferQueue() {
  const { transfers, isQueueOpen, toggleQueue, clearCompleted, removeTransfer } = useTransferStore();

  if (!isQueueOpen) return null;

  const activeTransfers = Object.values(transfers).sort((a, b) => b.timestamp - a.timestamp);

  const inProgressCount = activeTransfers.filter(t => t.status === 'in_progress' || t.status === 'pending').length;

  return (
    <div aria-label="Transfers" role="region" className="pointer-events-auto flex max-h-[min(600px,100%)] min-h-0 w-[32rem] max-w-full flex-col rounded-lg border border-gray-200 bg-white shadow-xl">
      <div className="p-3 border-b flex shrink-0 items-center justify-between bg-gray-50 rounded-t-lg">
        <div className="flex items-center gap-2">
          <h3 className="font-medium text-sm text-gray-800">Transfers</h3>
          {inProgressCount > 0 && (
            <span className="bg-blue-100 text-blue-700 text-xs px-2 py-0.5 rounded-full font-medium">
              {inProgressCount} active
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={clearCompleted} className="h-7 text-xs px-2" title="Clear completed">
            Clear
          </Button>
          <Button aria-label="Close transfers" variant="ghost" size="icon" onClick={toggleQueue} className="h-7 w-7">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-2">
        {activeTransfers.length === 0 ? (
          <div className="p-4 text-center text-sm text-gray-500">
            No active transfers
          </div>
        ) : (
          <div className="space-y-2">
            {activeTransfers.map((item) => {
              const progress = item.total > 0 ? (item.loaded / item.total) * 100 : 0;

              return (
                <div key={item.id} className="p-3 rounded-md border bg-white flex flex-col gap-2">
                  <div className="flex justify-between items-start">
                    <div className="flex min-w-0 items-start gap-2">
                      {item.type !== 'download' ? (
                        <Upload className="h-4 w-4 text-blue-500 shrink-0" />
                      ) : (
                        <Download className="h-4 w-4 text-green-500 shrink-0" />
                      )}
                      <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere] select-text" title={item.fileName}>
                        {item.fileName}
                      </span>
                    </div>

                    <button
                      disabled={["copy", "move", "clone"].includes(item.type) && (item.status === "pending" || item.status === "in_progress")}
                      type="button"
                      aria-label={`Dismiss ${item.fileName} transfer`}
                      onClick={() => removeTransfer(item.id)}
                      className="text-gray-400 hover:text-gray-700 shrink-0 ml-2"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div role="status" className="flex items-center gap-1.5 text-xs text-gray-600">
                    {item.status === 'completed' && <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-green-600" />}
                    {item.status === 'failed' && <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 text-red-600" />}
                    {item.status === 'pending' && <Clock aria-hidden="true" className="h-3.5 w-3.5" />}
                    {item.status === 'in_progress' && <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />}
                    <span className="sr-only">{item.fileName} </span>
                    <span>{transferStatus[item.type][item.status]}</span>
                    {item.type === 'upload' && item.total > 0 && <span>· {formatBytes(item.total)}</span>}
                  </div>

                  {item.type === 'download' && (item.status === 'in_progress' || item.status === 'pending') && (
                    <div className="space-y-1.5">
                      <Progress value={progress} className="h-1.5" />
                      <div className="flex justify-between text-xs text-gray-500">
                        <span>{formatBytes(item.loaded)} / {formatBytes(item.total)}</span>
                        <span>{Math.round(progress)}%</span>
                      </div>
                    </div>
                  )}

                  {item.detail && <div className="text-xs text-gray-600 [overflow-wrap:anywhere] select-text">{item.detail}</div>}
                  {item.status === 'failed' && item.error && (
                    <div className="rounded-md bg-red-50 p-2 text-xs leading-relaxed text-red-700 whitespace-pre-wrap [overflow-wrap:anywhere] select-text">
                      {item.error}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
