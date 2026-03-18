import { useTransferStore } from "../../store/transferStore";
import { ScrollArea } from "../ui/scroll-area";
import { Button } from "../ui/button";
import { formatBytes } from "../../utils/formatters";
import { X, Upload, Download, CheckCircle2, AlertCircle, Clock } from "lucide-react";
import { Progress } from "../ui/progress";

export function TransferQueue() {
  const { transfers, isQueueOpen, toggleQueue, clearCompleted, removeTransfer } = useTransferStore();

  if (!isQueueOpen) return null;

  const activeTransfers = Object.values(transfers).sort((a, b) => b.timestamp - a.timestamp);

  const inProgressCount = activeTransfers.filter(t => t.status === 'in_progress' || t.status === 'pending').length;

  return (
    <div className="absolute bottom-4 right-4 w-96 bg-white rounded-lg shadow-xl border border-gray-200 flex flex-col max-h-[600px] z-50">
      <div className="p-3 border-b flex items-center justify-between bg-gray-50 rounded-t-lg">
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
          <Button variant="ghost" size="icon" onClick={toggleQueue} className="h-7 w-7">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <ScrollArea className="flex-1 p-2">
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
                    <div className="flex items-center gap-2 overflow-hidden">
                      {item.type === 'upload' ? (
                        <Upload className="h-4 w-4 text-blue-500 shrink-0" />
                      ) : (
                        <Download className="h-4 w-4 text-green-500 shrink-0" />
                      )}
                      <span className="text-sm font-medium truncate" title={item.fileName}>
                        {item.fileName}
                      </span>
                    </div>

                    {item.status === 'completed' && <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />}
                    {item.status === 'failed' && <AlertCircle className="h-4 w-4 text-red-500 shrink-0" />}
                    {item.status === 'pending' && <Clock className="h-4 w-4 text-gray-400 shrink-0" />}

                    <button
                      onClick={() => removeTransfer(item.id)}
                      className="text-gray-400 hover:text-gray-700 shrink-0 ml-2"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {(item.status === 'in_progress' || item.status === 'pending') && (
                    <div className="space-y-1.5">
                      <Progress value={progress} className="h-1.5" />
                      <div className="flex justify-between text-xs text-gray-500">
                        <span>{formatBytes(item.loaded)} / {formatBytes(item.total)}</span>
                        <span>{Math.round(progress)}%</span>
                      </div>
                    </div>
                  )}

                  {item.status === 'failed' && item.error && (
                    <div className="text-xs text-red-500 line-clamp-2" title={item.error}>
                      {item.error}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}
