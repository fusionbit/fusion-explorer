import { useEffect, useState } from "react";
import { useCredentialStore } from "./store/credentialStore";
import { useExplorerStore, type S3Object } from "./store/explorerStore";
import { useTransferStore } from "./store/transferStore";
import { useTransferEvents } from "./hooks/useTransferEvents";
import { useDragDropUpload } from "./hooks/useDragDropUpload";
import { useCallbackEvents } from "./hooks/useCallbackEvents";
import { invoke } from "@tauri-apps/api/core";
import { ProfileSelection } from "./components/auth/ProfileSelection";
import { Sidebar } from "./components/layout/Sidebar";
import { Toolbar } from "./components/layout/Toolbar";
import { GlobalSearch } from "./components/layout/GlobalSearch";
import { FileList } from "./components/explorer/FileList";
import { FileGrid } from "./components/explorer/FileGrid";
import { ExplorerActions } from "./components/explorer/ExplorerActions";
import { TransferQueue } from "./components/transfer/TransferQueue";
import { DownloadProgressPanel } from "./components/transfer/DownloadProgressPanel";
import { Database, UploadCloud, ArrowUpDown, LogOut, Settings } from "lucide-react";
import { CallbackSettingsDialog } from "./components/dialogs/CallbackSettingsDialog";
import { FusionLogo } from "./components/ui/fusion-logo";
import "./App.css";

function AppContent() {
  const { isAuthenticated, activeProfile, credentials, loadProfiles } = useCredentialStore();
  const bucketName = credentials?.provider === "aws" ? credentials.bucket_name : null;
  const [callbackDialogOpen, setCallbackDialogOpen] = useState(false);
  const { selectedBucket, currentPrefix, objects, error, setObjects, setIsLoading, setError, viewMode } = useExplorerStore();
  const { toggleQueue, transfers } = useTransferStore();

  useTransferEvents();
  useCallbackEvents();
  const { isDragging } = useDragDropUpload();

  const activeTransfersCount = Object.values(transfers).filter(
    t => t.status === 'in_progress' || t.status === 'pending'
  ).length;

  useEffect(() => {
    loadProfiles();
  }, [loadProfiles]);

  useEffect(() => {
    let active = true;

    async function loadObjects() {
      if (!isAuthenticated || !selectedBucket) return;

      setIsLoading(true);
      setError(null);

      try {
        const objects = await invoke<S3Object[]>('list_objects', {
          bucket: selectedBucket,
          prefix: currentPrefix
        });
        if (active) setObjects(objects);
      } catch (err) {
        if (active) {
          console.error("Failed to load objects:", err);
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }

    loadObjects();
    return () => { active = false; };
  }, [isAuthenticated, selectedBucket, currentPrefix, setObjects, setIsLoading, setError]);

  if (!isAuthenticated) {
    return <ProfileSelection />;
  }

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <header className="bg-white border-b shrink-0 shadow-sm z-10">
        <div className="h-14 flex items-center px-5 justify-between">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <FusionLogo className="w-8" />
            <div className="leading-tight">
              <span className="font-bold text-base text-gray-900 tracking-tight">Fusion Explorer</span>
            </div>
          </div>

          {/* Right controls */}
          <div className="flex items-center gap-2">
            {/* Transfers button */}
            <button
              onClick={toggleQueue}
              className="relative flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900 transition-colors"
            >
              <ArrowUpDown className="w-4 h-4" />
              Transfers
              {activeTransfersCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-blue-500 text-white text-[10px] min-w-[16px] h-4 px-0.5 flex items-center justify-center rounded-full font-semibold">
                  {activeTransfersCount}
                </span>
              )}
            </button>

            <div className="h-5 w-px bg-gray-200 mx-1" />

            {/* Profile avatar */}
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-blue-100 flex items-center justify-center shrink-0">
                <span className="text-xs font-semibold text-blue-700 uppercase">
                  {(activeProfile ?? "?").slice(0, 2)}
                </span>
              </div>
              <span className="text-sm font-medium text-gray-700 hidden sm:inline-block max-w-[120px] truncate">
                {activeProfile}
              </span>
            </div>

            {/* Callback Settings */}
            <button
              onClick={() => setCallbackDialogOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition-colors"
              title="Callback Settings"
            >
              <Settings className="w-4 h-4" />
            </button>

            {/* Logout */}
            <button
              onClick={() => useCredentialStore.getState().logout()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-gray-500 hover:bg-red-50 hover:text-red-600 transition-colors"
              title="Logout"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {!bucketName && <Sidebar key={activeProfile} />}

        <div className="flex-1 flex flex-col min-w-0 bg-white relative">
          <Toolbar showBucketFavorite={!bucketName} />
          <ExplorerActions />

          <div className="flex-1 flex flex-col overflow-hidden relative">
            {selectedBucket && error && (
              <p role="alert" className="mx-4 mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 break-words">
                {error}
              </p>
            )}

            {!selectedBucket ? (
              <div className="flex-1 flex items-center justify-center">
                <div className="text-center">
                  <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Database className="w-8 h-8 text-blue-500" />
                  </div>
                  <h3 className="text-lg font-medium text-gray-900 mb-1">No Bucket Selected</h3>
                  <p className="text-sm text-gray-500">Select a bucket from the sidebar to browse its contents</p>
                </div>
              </div>
            ) : (!error || objects.length > 0) && (
              viewMode === 'list' ? <FileList /> : <FileGrid />
            )}

            <div className="pointer-events-none absolute inset-4 z-40 flex flex-col items-end justify-end gap-2">
              <DownloadProgressPanel />
              <TransferQueue />
            </div>

            {isDragging && (
              <div className="absolute inset-0 z-50 bg-blue-50/90 flex flex-col items-center justify-center border-4 border-dashed border-blue-400 m-4 rounded-xl">
                <UploadCloud className="w-16 h-16 text-blue-500 mb-4 animate-bounce" />
                <h3 className="text-2xl font-bold text-blue-700">Drop files or folders to upload</h3>
                <p className="text-blue-500 mt-2">Uploading to: {selectedBucket}/{currentPrefix}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <GlobalSearch bucketName={bucketName} />
      <CallbackSettingsDialog 
        open={callbackDialogOpen} 
        onOpenChange={setCallbackDialogOpen} 
      />
    </div>
  );
}

function App() {
  return (
    <main className="min-h-screen bg-gray-100 flex flex-col">
      <AppContent />
    </main>
  );
}

export default App;
