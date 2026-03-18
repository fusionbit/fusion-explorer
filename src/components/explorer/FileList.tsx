import { useExplorerStore, S3Object } from "../../store/explorerStore";
import { formatBytes, formatDate } from "../../utils/formatters";
import { getFileIcon } from "../../utils/fileTypes";
import { Folder } from "lucide-react";
import { ScrollArea } from "../ui/scroll-area";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { ObjectContextMenu } from "./ObjectContextMenu";
import { invoke } from "@tauri-apps/api/core";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function FileList() {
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
    searchQuery
  } = useExplorerStore();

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
    <ScrollArea className="flex-1 w-full" onClick={() => clearSelection()}>
      <div className="min-w-full inline-block align-middle">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50 sticky top-0 z-10">
            <tr>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Name</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-32">Size</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-48">Type</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-48">Last Modified</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {filteredObjects.map((obj) => (
              <ObjectContextMenu key={obj.key} object={obj} onRefresh={handleRefresh}>
                <tr
                  className={cn(
                    "cursor-default group transition-colors",
                    selectedObjects.has(obj.key) ? "bg-blue-100" : "hover:bg-blue-50"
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
                  <td className="px-6 py-2 whitespace-nowrap">
                    <div className="flex items-center gap-3 text-sm text-gray-900">
                      {obj.is_folder ? (
                        <Folder className="w-5 h-5 text-blue-500 fill-blue-100 shrink-0" />
                      ) : (
                        getFileIcon(obj.key, "w-5 h-5 text-gray-400 shrink-0")
                      )}
                      <span className="truncate group-hover:text-blue-700 select-none">
                        {obj.key}
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-2 whitespace-nowrap text-sm text-gray-500">
                    {obj.is_folder ? "—" : formatBytes(obj.size)}
                  </td>
                  <td className="px-6 py-2 whitespace-nowrap text-sm text-gray-500">
                    {obj.is_folder ? "Folder" : (obj.key.split('.').pop()?.toUpperCase() || "File")}
                  </td>
                  <td className="px-6 py-2 whitespace-nowrap text-sm text-gray-500">
                    {obj.is_folder ? "—" : formatDate(obj.last_modified)}
                  </td>
                </tr>
              </ObjectContextMenu>
            ))}
          </tbody>
        </table>
      </div>
    </ScrollArea>
  );
}
