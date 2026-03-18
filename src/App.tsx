import { useEffect } from "react";
import { useCredentialStore } from "./store/credentialStore";
import { useExplorerStore } from "./store/explorerStore";
import { useTransferStore } from "./store/transferStore";
import { useTransferEvents } from "./hooks/useTransferEvents";
import { useDragDropUpload } from "./hooks/useDragDropUpload";
import { invoke } from "@tauri-apps/api/core";
import { ProfileSelection } from "./components/auth/ProfileSelection";
import { Sidebar } from "./components/layout/Sidebar";
import { Toolbar } from "./components/layout/Toolbar";
import { GlobalSearch } from "./components/layout/GlobalSearch";
import { FileList } from "./components/explorer/FileList";
import { FileGrid } from "./components/explorer/FileGrid";
import { ExplorerActions } from "./components/explorer/ExplorerActions";
import { TransferQueue } from "./components/transfer/TransferQueue";
import { Database, UploadCloud } from "lucide-react";
import "./App.css";

function AppContent() {
  const { isAuthenticated, loadProfiles } = useCredentialStore();
  const { selectedBucket, currentPrefix, setObjects, setIsLoading, setError, viewMode } = useExplorerStore();
  const { toggleQueue, transfers } = useTransferStore();

  useTransferEvents();
  const { isDragging } = useDragDropUpload();

  const activeTransfersCount = Object.values(transfers).filter(
    t => t.status === 'in_progress' || t.status === 'pending'
  ).length;

  useEffect(() => {
    loadProfiles();
  }, [loadProfiles]);

  useEffect(() => {
    async function loadObjects() {
      if (!selectedBucket) return;

      setIsLoading(true);
      setError(null);

      try {
        const objects = await invoke('list_objects', {
          bucket: selectedBucket,
          prefix: currentPrefix
        });
        setObjects(objects as any);
      } catch (err) {
        console.error("Failed to load objects:", err);
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsLoading(false);
      }
    }

    loadObjects();
  }, [selectedBucket, currentPrefix, setObjects, setIsLoading, setError]);

  if (!isAuthenticated) {
    return <ProfileSelection />;
  }

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <header className="bg-white border-b h-12 flex items-center px-4 shrink-0 shadow-sm z-10 justify-between">
        <h1 className="font-semibold text-lg text-gray-800 flex items-center gap-2">
          <Database className="w-5 h-5 text-blue-600" />
          Fusion Explorer
        </h1>

        <div className="flex items-center gap-4">
          <button
            onClick={toggleQueue}
            className="text-sm font-medium text-gray-600 hover:text-gray-900 transition-colors relative"
          >
            Transfers
            {activeTransfersCount > 0 && (
              <span className="absolute -top-2 -right-3 bg-blue-500 text-white text-[10px] w-4 h-4 flex items-center justify-center rounded-full">
                {activeTransfersCount}
              </span>
            )}
          </button>

          <div className="h-4 w-px bg-gray-300" />

          <span className="text-sm text-gray-500 hidden sm:inline-block">
            {useCredentialStore.getState().activeProfile}
          </span>
          <button
            onClick={() => useCredentialStore.getState().logout()}
            className="text-sm font-medium text-gray-500 hover:text-red-600 transition-colors"
          >
            Logout
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <Sidebar />

        <div className="flex-1 flex flex-col min-w-0 bg-white relative">
          <Toolbar />
          <ExplorerActions />

          <div className="flex-1 flex flex-col overflow-hidden relative">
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
            ) : (
              viewMode === 'list' ? <FileList /> : <FileGrid />
            )}

            <TransferQueue />

            {isDragging && (
              <div className="absolute inset-0 z-50 bg-blue-50/90 flex flex-col items-center justify-center border-4 border-dashed border-blue-400 m-4 rounded-xl">
                <UploadCloud className="w-16 h-16 text-blue-500 mb-4 animate-bounce" />
                <h3 className="text-2xl font-bold text-blue-700">Drop files to upload</h3>
                <p className="text-blue-500 mt-2">Uploading to: {selectedBucket}/{currentPrefix}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <GlobalSearch />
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
