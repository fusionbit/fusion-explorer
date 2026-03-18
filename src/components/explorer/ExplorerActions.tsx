import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { useExplorerStore } from "../../store/explorerStore";
import { Button } from "../ui/button";
import { Upload, Download, Trash2, FolderPlus } from "lucide-react";
import { useState } from "react";
import { CreateFolderDialog } from "../dialogs/CreateFolderDialog";

export function ExplorerActions() {
  const { 
    selectedBucket, 
    currentPrefix, 
    selectedObjects, 
    objects,
    setIsLoading,
    setError,
    clearSelection
  } = useExplorerStore();

  const [isCreateFolderOpen, setIsCreateFolderOpen] = useState(false);

  const handleRefresh = async () => {
    if (!selectedBucket) return;
    setIsLoading(true);
    try {
      const newObjects = await invoke('list_objects', {
        bucket: selectedBucket,
        prefix: currentPrefix
      });
      useExplorerStore.getState().setObjects(newObjects as any);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpload = async () => {
    if (!selectedBucket) return;

    try {
      const selectedFiles = await open({
        multiple: true,
        directory: false,
      });

      if (!selectedFiles) return;

      const files = Array.isArray(selectedFiles) ? selectedFiles : [selectedFiles];
      
      for (const file of files) {
        await invoke('upload_file', {
          bucket: selectedBucket,
          prefix: currentPrefix,
          filePath: file
        });
      }

      await handleRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownload = async () => {
    if (!selectedBucket || selectedObjects.size === 0) return;

    try {
      const selectedObj = Array.from(selectedObjects)[0];
      const isFolder = objects.find(o => o.key === selectedObj)?.is_folder;
      
      if (isFolder) {
        setError("Folder download is not supported yet.");
        return;
      }

      if (selectedObjects.size > 1) {
        // Multi-file download logic would go here (e.g. prompt for directory)
        setError("Multi-file download requires choosing a directory, coming soon.");
        return;
      }

      const defaultName = selectedObj.split('/').pop() || selectedObj;
      const savePath = await save({
        defaultPath: defaultName,
      });

      if (!savePath) return;

      setIsLoading(true);
      await invoke('download_file', {
        bucket: selectedBucket,
        key: currentPrefix + selectedObj,
        downloadPath: savePath
      });

    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
      clearSelection();
    }
  };

  const handleDelete = async () => {
    if (!selectedBucket || selectedObjects.size === 0) return;

    // In a real app we'd use a confirmation dialog component here
    if (!window.confirm(`Are you sure you want to delete ${selectedObjects.size} items?`)) {
      return;
    }

    setIsLoading(true);
    try {
      const keysToDelete = Array.from(selectedObjects).map(key => currentPrefix + key);
      
      await invoke('delete_objects', {
        bucket: selectedBucket,
        keys: keysToDelete
      });

      clearSelection();
      await handleRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  };

  if (!selectedBucket) return null;

  return (
    <>
      <div className="h-12 border-b bg-white flex items-center px-4 gap-2 shrink-0">
        <Button 
          variant="outline" 
          size="sm" 
          className="gap-2"
          onClick={handleUpload}
        >
          <Upload className="h-4 w-4" />
          Upload
        </Button>
        <Button 
          variant="outline" 
          size="sm" 
          className="gap-2"
          onClick={() => setIsCreateFolderOpen(true)}
        >
          <FolderPlus className="h-4 w-4" />
          New Folder
        </Button>

        <div className="h-6 w-px bg-gray-200 mx-2" />

        <Button 
          variant="outline" 
          size="sm" 
          className="gap-2"
          onClick={handleDownload}
          disabled={selectedObjects.size === 0}
        >
          <Download className="h-4 w-4" />
          Download {selectedObjects.size > 0 && `(${selectedObjects.size})`}
        </Button>
        <Button 
          variant="outline" 
          size="sm" 
          className="gap-2 text-red-600 hover:text-red-700 hover:bg-red-50"
          onClick={handleDelete}
          disabled={selectedObjects.size === 0}
        >
          <Trash2 className="h-4 w-4" />
          Delete
        </Button>
      </div>

      <CreateFolderDialog 
        open={isCreateFolderOpen} 
        onOpenChange={setIsCreateFolderOpen}
        onSuccess={handleRefresh}
      />
    </>
  );
}
