import { useExplorerStore } from "../../store/explorerStore";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ChevronRight, Home, ArrowUp, RefreshCw, LayoutGrid, List as ListIcon, Search, Star, Image as ImageIcon } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { Switch } from "../ui/switch";
import { Label } from "../ui/label";

export function Toolbar() {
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
    searchQuery,
    setSearchQuery,
    favoriteBuckets,
    toggleFavoriteBucket,
    loadPreviews,
    setLoadPreviews
  } = useExplorerStore();

  const handleRefresh = async () => {
    if (!selectedBucket) return;

    setIsLoading(true);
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
    <div className="h-12 border-b bg-white flex items-center px-4 gap-2 shrink-0 justify-between">
      <div className="flex items-center flex-1 overflow-hidden">
        <div className="flex items-center gap-1 mr-4 shrink-0">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={navigateUp}
            disabled={!currentPrefix}
            title="Go up"
          >
            <ArrowUp className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={handleRefresh}
            title="Refresh"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center overflow-x-auto whitespace-nowrap scrollbar-hide text-sm">
          <button
            onClick={() => setCurrentPrefix('')}
            className="flex items-center gap-1.5 px-2 py-1 hover:bg-gray-100 rounded text-gray-700 font-medium"
          >
            <Home className="h-4 w-4" />
            {selectedBucket}
          </button>

          <button
            onClick={() => toggleFavoriteBucket(selectedBucket)}
            className="ml-1 p-1 hover:bg-gray-100 rounded text-gray-400 shrink-0"
            title={isFav ? "Remove from favorites" : "Add to favorites"}
          >
            <Star
              className={`w-4 h-4 ${isFav ? "fill-yellow-400 text-yellow-500" : "hover:text-yellow-500"}`}
            />
          </button>

          {segments.map((segment, index) => {
            const prefix = segments.slice(0, index + 1).join('/') + '/';
            return (
              <div key={prefix} className="flex items-center">
                <ChevronRight className="h-4 w-4 text-gray-400 mx-1 shrink-0" />
                <button
                  onClick={() => setCurrentPrefix(prefix)}
                  className="px-2 py-1 hover:bg-gray-100 rounded text-gray-700"
                >
                  {segment}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 ml-4">
        <div className="relative w-48">
          <Search className="absolute left-2.5 top-2 h-4 w-4 text-gray-400" />
          <Input
            type="text"
            placeholder="Search files..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 pl-8 text-sm"
          />
        </div>

        <div className="h-6 w-px bg-gray-200 mx-2" />

        <Button
          variant={viewMode === 'list' ? 'secondary' : 'ghost'}
          size="icon"
          className="h-8 w-8"
          onClick={() => setViewMode('list')}
          title="List view"
        >
          <ListIcon className="h-4 w-4" />
        </Button>
        <Button
          variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
          size="icon"
          className="h-8 w-8"
          onClick={() => setViewMode('grid')}
          title="Grid view"
        >
          <LayoutGrid className="h-4 w-4" />
        </Button>

        {viewMode === 'grid' && (
          <>
            <div className="h-6 w-px bg-gray-200 mx-2" />
            <div className="flex items-center space-x-2 mr-2" title="Load thumbnails for images in grid view">
              <Switch
                id="load-previews"
                checked={loadPreviews}
                onCheckedChange={setLoadPreviews}
              />
              <Label htmlFor="load-previews" className="text-xs text-gray-600 flex items-center gap-1 cursor-pointer">
                <ImageIcon className="h-3 w-3" />
                Previews
              </Label>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
