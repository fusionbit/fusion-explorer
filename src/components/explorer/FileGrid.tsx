import { useExplorerStore, S3Object } from "../../store/explorerStore";
import { formatBytes } from "../../utils/formatters";
import { getFileIcon } from "../../utils/fileTypes";
import { Folder } from "lucide-react";
import { ScrollArea } from "../ui/scroll-area";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { ObjectContextMenu } from "./ObjectContextMenu";
import { invoke } from "@tauri-apps/api/core";
import { ImageThumbnail } from "./ImageThumbnail";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function FileGrid() {
  const {
    objects,
    setCurrentPrefix,
    currentPrefix,
    isLoading,
    selectedObjects,
    toggleObjectSelection,
    clearSelection,
    selectedBucket,
    setObjects,
    setError,
    searchQuery,
    loadPreviews
  } = useExplorerStore();

  const hasSelection = selectedObjects.size > 0;

  const handleRefresh = async () => {
    if (!selectedBucket) return;
    try {
      const newObjects = await invoke('list_objects', {
        bucket: selectedBucket,
        prefix: currentPrefix
      });
      setObjects(newObjects as any);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDoubleClick = (obj: S3Object) => {
    if (obj.is_folder) {
      setCurrentPrefix(currentPrefix + obj.key);
    }
  };

  const handleClick = (e: React.MouseEvent, obj: S3Object) => {
    if (e.metaKey || e.ctrlKey) {
      toggleObjectSelection(obj.key, true);
    } else {
      clearSelection();
      toggleObjectSelection(obj.key, false);
    }
  };

  const filteredObjects = objects.filter(obj =>
    obj.key.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const isImage = (key: string) => {
    const ext = key.split('.').pop()?.toLowerCase() || '';
    return ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext);
  };

  if (isLoading && objects.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-gray-500">
        Loading...
      </div>
    );
  }

  if (objects.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-gray-500" onClick={clearSelection}>
        This folder is empty
      </div>
    );
  }

  if (filteredObjects.length === 0 && searchQuery) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-gray-500" onClick={clearSelection}>
        No files match your search "{searchQuery}"
      </div>
    );
  }

  return (
    <ScrollArea className="flex-1 w-full p-4" onClick={() => clearSelection()}>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
        {filteredObjects.map((obj) => (
          <ObjectContextMenu key={obj.key} object={obj} onRefresh={handleRefresh}>
            <div
              className={cn(
                "relative flex flex-col items-center justify-center p-4 rounded-lg cursor-default group border transition-colors",
                selectedObjects.has(obj.key)
                  ? "bg-blue-100 border-blue-300"
                  : "border-transparent hover:bg-blue-50 hover:border-blue-100"
              )}
              onClick={(e) => {
                e.stopPropagation();
                handleClick(e, obj);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                handleDoubleClick(obj);
              }}
            >
              <div
                className={cn(
                  "absolute top-2 left-2 z-10 transition-opacity",
                  selectedObjects.has(obj.key) || hasSelection ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                )}
                onClick={e => e.stopPropagation()}
              >
                <input
                  type="checkbox"
                  checked={selectedObjects.has(obj.key)}
                  onChange={() => toggleObjectSelection(obj.key, true)}
                  className="w-4 h-4 rounded border-gray-300 text-blue-600 cursor-pointer accent-blue-600"
                />
              </div>
              <div className="w-16 h-16 flex items-center justify-center mb-3 overflow-hidden rounded">
                {obj.is_folder ? (
                  <Folder className="w-14 h-14 text-blue-500 fill-blue-100" />
                ) : (
                  loadPreviews && isImage(obj.key) ? (
                    <ImageThumbnail object={obj} className="w-full h-full object-cover rounded shadow-sm" />
                  ) : (
                    getFileIcon(obj.key, "w-12 h-12 text-gray-400")
                  )
                )}
              </div>
              <div className="w-full text-center">
                <p className="text-sm font-medium text-gray-900 truncate group-hover:text-blue-700 w-full select-none px-1" title={obj.key}>
                  {obj.key}
                </p>
                {!obj.is_folder && (
                  <p className="text-xs text-gray-500 mt-1">
                    {formatBytes(obj.size)}
                  </p>
                )}
              </div>
            </div>
          </ObjectContextMenu>
        ))}
      </div>
    </ScrollArea>
  );
}
