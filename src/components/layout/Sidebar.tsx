import { useEffect, useState } from "react";
import { listBuckets } from "../../lib/storageReads";
import { useExplorerStore } from "../../store/explorerStore";
import { ScrollArea } from "../ui/scroll-area";
import { Database, Loader2, Search, Star, HardDrive, Usb } from "lucide-react";
import { Input } from "../ui/input";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

import type { LocalDrive } from "../local/LocalExplorer";

export function Sidebar({ drives, localPath, onSelectDrive, driveError }: { drives: LocalDrive[]; localPath?: string; onSelectDrive: (drive: LocalDrive) => void; driveError: string }) {
  const {
    buckets,
    selectedBucket,
    setBuckets,
    setSelectedBucket,
    favoriteBuckets
  } = useExplorerStore();

  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadBuckets() {
      try {
        const fetchedBuckets = await listBuckets();
        if (active) setBuckets(fetchedBuckets);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) setIsLoading(false);
      }
    }

    loadBuckets();
    return () => { active = false; };
  }, [setBuckets]);

  const filteredBuckets = buckets.filter(bucket =>
    bucket.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Sort buckets: Favorites first, then alphabetical
  const sortedBuckets = [...filteredBuckets].sort((a, b) => {
    const aFav = favoriteBuckets.includes(a.name);
    const bFav = favoriteBuckets.includes(b.name);

    if (aFav && !bFav) return -1;
    if (!aFav && bFav) return 1;

    return a.name.localeCompare(b.name);
  });

  return (
    <div className="w-64 bg-gray-50 border-r flex flex-col h-full overflow-hidden shrink-0">
      <div className="p-3 border-b flex flex-col gap-3 bg-white shrink-0">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-sm text-gray-700 uppercase tracking-wider flex items-center gap-2">
            <Database className="w-4 h-4 text-blue-600" />
            Drives
          </span>
          {isLoading && <Loader2 className="w-4 h-4 animate-spin text-gray-400" />}
        </div>
        <div className="relative">
          <Search className="absolute left-2.5 top-2 h-4 w-4 text-gray-400" />
          <Input
            type="text"
            placeholder="Search cloud buckets..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 pl-8 text-sm bg-gray-50"
          />
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-2 border-b">
          {[false, true].map(external => (
            <div key={String(external)} className="mb-2">
              <div className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{external ? "Portable / External" : "System / Internal"}</div>
              {drives.filter(drive => drive.external === external).map(drive => (
                <button key={drive.path} title={drive.path} onClick={() => onSelectDrive(drive)} className={cn("w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm text-left", localPath === drive.path ? "bg-blue-100 text-blue-700 font-medium" : "hover:bg-gray-200 text-gray-700")}>
                  {external ? <Usb className="h-4 w-4 shrink-0" /> : <HardDrive className="h-4 w-4 shrink-0" />}<span className="truncate">{drive.name}</span>
                </button>
              ))}
              {!drives.some(drive => drive.external === external) && <p className="px-3 text-xs text-gray-400">No drives detected</p>}
            </div>
          ))}
          {driveError && <p role="alert" className="px-3 text-xs text-red-700">{driveError}</p>}
        </div>
        <div className="px-5 pt-3 text-xs uppercase text-gray-500 font-semibold">Cloud buckets</div>
        <div className="p-2 space-y-1">
          {error && (
            <p role="alert" className="text-sm text-red-700 p-2 break-words">{error}</p>
          )}

          {buckets.length === 0 && !isLoading && !error && (
            <div className="text-sm text-gray-500 p-2 text-center">
              No buckets found
            </div>
          )}

          {buckets.length > 0 && sortedBuckets.length === 0 && (
            <div className="text-sm text-gray-500 p-2 text-center">
              No matching buckets
            </div>
          )}

          {sortedBuckets.map((bucket) => {
            const isFav = favoriteBuckets.includes(bucket.name);
            return (
              <button
                key={bucket.name}
                onClick={() => setSelectedBucket(bucket.name)}
                className={cn(
                  "w-full text-left px-3 py-2 rounded-md flex items-center gap-2 text-sm transition-colors min-w-0",
                  selectedBucket === bucket.name
                    ? (isFav ? "bg-amber-100 text-amber-900 font-medium" : "bg-blue-100 text-blue-700 font-medium")
                    : (isFav ? "bg-amber-50 text-amber-700 hover:bg-amber-100/70" : "text-gray-700 hover:bg-gray-200")
                )}
              >
                <Database className={cn(
                  "w-4 h-4 shrink-0",
                  selectedBucket === bucket.name
                    ? (isFav ? "text-amber-600" : "text-blue-600")
                    : (isFav ? "text-amber-500" : "text-gray-400")
                )} />
                <span className="truncate flex-1">{bucket.name}</span>
                {isFav && (
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500 shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </ScrollArea>

      <div className="p-3 border-t bg-white text-xs text-gray-500 shrink-0">
        {filteredBuckets.length} {filteredBuckets.length === 1 ? 'bucket' : 'buckets'}
      </div>
    </div>
  );
}
