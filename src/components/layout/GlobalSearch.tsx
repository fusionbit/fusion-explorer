import { useState, useEffect } from "react";
import { Command } from "cmdk";
import { listBuckets, listObjects } from "../../lib/storageReads";
import { Search, Loader2, File, Database, X } from "lucide-react";
import { useExplorerStore } from "../../store/explorerStore";
import { formatBytes, formatDate } from "../../utils/formatters";

interface SearchResult {
  bucket: string;
  key: string;
  size: number;
  last_modified: string;
}

export function GlobalSearch({ bucketName }: { bucketName?: string | null }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const { setSelectedBucket, setCurrentPrefix } = useExplorerStore();

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((open) => !open);
      }
    };

    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setResults([]);
      return;
    }
  }, [open]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      if (!query.trim()) {
        setResults([]);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      try {
        const targets = bucketName ? [{ name: bucketName }] : await listBuckets();
        const needle = query.toLowerCase();
        const matches: SearchResult[] = [];
        // Reuse the same root pages as navigation. Limit concurrent bucket reads.
        for (let i = 0; active && i < targets.length; i += 6) {
          const pages = await Promise.all(targets.slice(i, i + 6).map(async ({ name }) => {
            const rows = await listObjects(name, "").catch(() => []);
            return rows.filter(row => row.key.toLowerCase().includes(needle))
              .map(row => ({ ...row, bucket: name }));
          }));
          for (const page of pages) matches.push(...page);
        }
        if (active) setResults(matches);
      } catch (err) {
        console.error("Search failed:", err);
        if (active) setResults([]);
      } finally {
        if (active) setIsLoading(false);
      }
    }, 500);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, bucketName]);

  const handleSelect = (result: SearchResult) => {
    const parts = result.key.split('/');
    parts.pop(); // Remove filename
    const prefix = parts.length > 0 ? parts.join('/') + '/' : '';
    
    setSelectedBucket(result.bucket);
    setCurrentPrefix(prefix);
    
    // Optionally set searchQuery to highlight the file in the view, 
    // but the user might just want to see it in the folder context
    // useExplorerStore.getState().setSearchQuery(result.key.split('/').pop() || '');
    
    setOpen(false);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-[20vh] p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden border">
        <Command className="flex flex-col h-full max-h-[60vh]">
          <div className="flex items-center border-b px-3">
            <Search className="h-5 w-5 text-gray-400 shrink-0" />
            <Command.Input 
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder={bucketName ? `Search ${bucketName}… (Cmd+K)` : "Search across all buckets... (Cmd+K)"}
              className="flex-1 border-0 bg-transparent py-4 px-3 outline-none focus:ring-0 text-base"
            />
            {isLoading && <Loader2 className="h-5 w-5 text-gray-400 animate-spin shrink-0" />}
            <button onClick={() => setOpen(false)} className="ml-2 p-1 hover:bg-gray-100 rounded">
              <X className="h-5 w-5 text-gray-500" />
            </button>
          </div>

          <Command.List className="overflow-y-auto p-2">
            {!isLoading && query && results.length === 0 && (
              <div className="py-14 text-center text-sm text-gray-500">
                No results found for "{query}".
              </div>
            )}
            
            {!query && (
              <div className="py-14 text-center text-sm text-gray-500">
                {bucketName ? `Start typing to search ${bucketName}.` : "Start typing to search across all your storage buckets."}
              </div>
            )}

            {results.map((result) => (
              <Command.Item
                key={`${result.bucket}-${result.key}`}
                value={`${result.bucket}/${result.key}`}
                onSelect={() => handleSelect(result)}
                className="flex items-center gap-3 px-3 py-2 rounded-md hover:bg-blue-50 cursor-pointer aria-selected:bg-blue-50 group"
              >
                <File className="h-5 w-5 text-gray-400 group-hover:text-blue-500 shrink-0" />
                <div className="flex-1 min-w-0 flex flex-col">
                  <span className="text-sm font-medium text-gray-900 truncate">
                    {result.key.split('/').pop()}
                  </span>
                  <div className="flex items-center gap-2 text-xs text-gray-500 mt-0.5 truncate">
                    <Database className="h-3 w-3" />
                    <span>{result.bucket}</span>
                    <span>•</span>
                    <span className="truncate">{result.key}</span>
                  </div>
                </div>
                <div className="text-xs text-gray-400 flex flex-col items-end shrink-0">
                  <span>{formatBytes(result.size)}</span>
                  {result.last_modified && (
                    <span>{formatDate(result.last_modified)}</span>
                  )}
                </div>
              </Command.Item>
            ))}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
