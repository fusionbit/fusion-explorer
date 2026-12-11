import { useExplorerStore } from "../../store/explorerStore";
import { ChevronRight, Home, ArrowUp, RefreshCw, LayoutGrid, List as ListIcon, Star, Image as ImageIcon } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { Switch } from "../ui/switch";
import { Label } from "../ui/label";

export function Toolbar({ showBucketFavorite }: { showBucketFavorite: boolean }) {
  const {
    selectedBucket,
    currentPrefix,
    setCurrentPrefix,
    navigateUp,
    setIsLoading,
    setObjects,
    setError,
    viewMode,
    setViewMode,
    favoriteBuckets,
    toggleFavoriteBucket,
    loadPreviews,
    setLoadPreviews
  } = useExplorerStore();

  const handleRefresh = async () => {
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
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  };

  if (!selectedBucket) {
    return (
      <div className="h-12 border-b bg-white flex items-center px-4 shrink-0 text-sm text-gray-500">
        Select a bucket to begin browsing
      </div>
    );
  }

  const segments = currentPrefix.split('/').filter(Boolean);
  const isFav = favoriteBuckets.includes(selectedBucket);

  return (
    <div className="border-b bg-white flex items-center px-3 gap-2 shrink-0 justify-between" style={{ height: '48px' }}>

      {/* ── Nav buttons ── */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          onClick={navigateUp}
          disabled={!currentPrefix}
          title="Go up"
          className="w-8 h-8 flex items-center justify-center rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-25 disabled:cursor-not-allowed transition-all"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
        <div className="w-px h-4 bg-gray-200" />
        <button
          onClick={handleRefresh}
          title="Refresh"
          className="w-8 h-8 flex items-center justify-center rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-all"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      <div className="h-4 w-px bg-gray-200 shrink-0" />

      {/* ── Address / path bar ── */}
      <div className="flex-1 min-w-0 flex items-center h-8 px-1 gap-0 overflow-x-auto scrollbar-hide cursor-default select-none">

        {showBucketFavorite && (
          <button
            onClick={() => toggleFavoriteBucket(selectedBucket)}
            title={isFav ? "Remove from favorites" : "Add to favorites"}
            className="shrink-0 mr-1 p-1 rounded hover:bg-gray-100 transition-colors"
          >
            <Star className={`w-3.5 h-3.5 transition-colors ${isFav ? "fill-yellow-400 text-yellow-400" : "text-gray-300 hover:text-yellow-400"}`} />
          </button>
        )}

        {/* Bucket root */}
        <button
          onClick={() => setCurrentPrefix('')}
          className="flex items-center gap-1.5 shrink-0 text-sm font-medium text-gray-600 hover:text-gray-900 rounded px-1 py-0.5 hover:bg-gray-100 transition-colors"
        >
          <Home className="h-3.5 w-3.5 text-gray-400" />
          {selectedBucket}
        </button>

        {/* Path segments */}
        {segments.map((segment, index) => {
          const prefix = segments.slice(0, index + 1).join('/') + '/';
          const isLast = index === segments.length - 1;
          return (
            <div key={prefix} className="flex items-center shrink-0">
              <ChevronRight className="h-3.5 w-3.5 text-gray-300 mx-0.5 shrink-0" />
              {isLast ? (
                <span className="text-sm font-semibold text-gray-800 px-1">{segment}</span>
              ) : (
                <button
                  onClick={() => setCurrentPrefix(prefix)}
                  className="text-sm text-gray-500 hover:text-gray-800 px-1 py-0.5 rounded hover:bg-black/5 transition-colors"
                >
                  {segment}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="h-4 w-px bg-gray-200 shrink-0" />

      {/* ── Right controls ── */}
      <div className="flex items-center gap-1.5 shrink-0">

        {/* Previews toggle — grid only */}
        {viewMode === 'grid' && (
          <>
            <div className="flex items-center gap-1.5">
              <Switch id="load-previews" checked={loadPreviews} onCheckedChange={setLoadPreviews} />
              <Label htmlFor="load-previews" className="text-xs text-gray-500 flex items-center gap-1 cursor-pointer select-none">
                <ImageIcon className="h-3 w-3" />
                Previews
              </Label>
            </div>
            <div className="h-4 w-px bg-gray-200" />
          </>
        )}

        {/* Segmented view toggle */}
        <div className="flex items-center bg-gray-100 rounded-lg p-0.5 gap-0.5">
          <button
            onClick={() => setViewMode('grid')}
            title="Grid view"
            className={`flex items-center justify-center w-8 h-8 rounded-md transition-all ${
              viewMode === 'grid' ? "bg-white shadow-sm text-blue-600" : "text-gray-400 hover:text-gray-700"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
          <div className="w-px h-4 bg-gray-300" />
          <button
            onClick={() => setViewMode('list')}
            title="List view"
            className={`flex items-center justify-center w-8 h-8 rounded-md transition-all ${
              viewMode === 'list' ? "bg-white shadow-sm text-blue-600" : "text-gray-400 hover:text-gray-700"
            }`}
          >
            <ListIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
