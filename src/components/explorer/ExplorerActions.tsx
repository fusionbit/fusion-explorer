import { invoke } from "@tauri-apps/api/core";
import { open, save, confirm } from "@tauri-apps/plugin-dialog";
import { useExplorerStore } from "../../store/explorerStore";
import { useDownloadProgressStore } from "../../store/downloadProgressStore";
import { useCredentialStore } from "../../store/credentialStore";
import { Button } from "../ui/button";
import { Upload, Download, Trash2, FolderPlus, X, Search } from "lucide-react";
import { Input } from "../ui/input";
import { useState, useEffect } from "react";
import { CreateFolderDialog } from "../dialogs/CreateFolderDialog";

export function ExplorerActions() {
  const { 
    selectedBucket, 
    currentPrefix, 
    selectedObjects, 
    objects,
    setIsLoading,
    setError,
    clearSelection,
    searchQuery,
    setSearchQuery,
  } = useExplorerStore();
  const { credentials } = useCredentialStore();

  const [isCreateFolderOpen, setIsCreateFolderOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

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
      
      const region = credentials && 'region' in credentials ? credentials.region : 'us-east-1';
      
      for (const file of files) {
        await invoke('upload_file', {
          bucket: selectedBucket,
          prefix: currentPrefix,
          filePath: file,
          region,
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
      const allItems = Array.from(selectedObjects);
      const isSingleFile =
        allItems.length === 1 &&
        !objects.find(o => o.key === allItems[0])?.is_folder;

      if (isSingleFile) {
        const selectedObj = allItems[0];
        const defaultName = selectedObj.split('/').pop() || selectedObj;
        const savePath = await save({ defaultPath: defaultName });

        if (!savePath) return;

        setIsLoading(true);
        await invoke('download_file', {
          bucket: selectedBucket,
          key: currentPrefix + selectedObj,
          downloadPath: savePath,
        });
      } else {
        const zipSavePath = await save({
          defaultPath: 'download.zip',
          filters: [{ name: 'ZIP Archive', extensions: ['zip'] }],
        });

        if (!zipSavePath) return;

        useDownloadProgressStore.getState().startDownload();
        setIsLoading(true);
        await invoke('download_files_as_zip', {
          bucket: selectedBucket,
          keys: allItems.map(obj => currentPrefix + obj),
          zipPath: zipSavePath,
          basePrefix: currentPrefix,
        });
      }

    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== "cancelled") {
        useDownloadProgressStore.getState().dismiss();
        setToast(msg);
      }
    } finally {
      setIsLoading(false);
      clearSelection();
    }
  };

  const handleDelete = async () => {
    if (!selectedBucket || selectedObjects.size === 0) return;

    const confirmed = await confirm(`Are you sure you want to delete ${selectedObjects.size} items?`, { title: 'Fusion Explorer', kind: 'warning' });
    if (!confirmed) {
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
      {toast && (
        <div className="mx-4 mt-2 px-4 py-2 bg-amber-50 border border-amber-200 rounded-md text-sm text-amber-800 flex items-center justify-between gap-2 shrink-0">
          <span>{toast}</span>
          <button onClick={() => setToast(null)} className="shrink-0 hover:text-amber-900">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <div className="h-12 border-b bg-white flex items-center px-4 gap-2 shrink-0 justify-between">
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

        {/* Search — right corner */}
        <div className="ml-auto relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400 pointer-events-none" />
          <Input
            type="text"
            placeholder="Search…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 w-48 pl-8 text-sm bg-gray-100 border-transparent focus:bg-white focus:border-blue-300 rounded-lg transition-colors"
          />
        </div>
      </div>

      <CreateFolderDialog 
        open={isCreateFolderOpen} 
        onOpenChange={setIsCreateFolderOpen}
        onSuccess={handleRefresh}
      />
    </>
  );
}
