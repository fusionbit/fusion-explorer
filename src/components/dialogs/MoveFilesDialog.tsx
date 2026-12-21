import { listObjects } from "../../lib/storageReads";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowUp, ChevronRight, Folder, FolderInput } from "lucide-react";
import type { S3Object } from "../../store/explorerStore";
import { Button } from "../ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "../ui/dialog";

export interface MoveFailure {
  key: string;
  reason: string;
}

interface MoveFilesDialogProps {
  bucket: string;
  sourcePrefix: string;
  files: string[];
  disabled: boolean;
  onMoved: (destination: string, files: string[], failures: MoveFailure[]) => void;
}

export function MoveFilesDialog({ bucket, sourcePrefix, files, disabled, onMoved }: MoveFilesDialogProps) {
  const [open, setOpen] = useState(false);
  const [moving, setMoving] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!moving) setOpen(nextOpen); }}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="gap-2"
          disabled={disabled || files.length === 0}
          title="Move selected files to a folder"
        >
          <FolderInput className="h-4 w-4" />
          Move{files.length > 0 && ` (${files.length})`}
        </Button>
      </DialogTrigger>
      {open && (
        <MoveDestination
          bucket={bucket}
          sourcePrefix={sourcePrefix}
          files={files}
          moving={moving}
          setMoving={setMoving}
          onCancel={() => setOpen(false)}
          onMoved={(destination, attemptedFiles, failures) => {
            onMoved(destination, attemptedFiles, failures);
            setOpen(false);
          }}
        />
      )}
    </Dialog>
  );
}

interface MoveDestinationProps extends Omit<MoveFilesDialogProps, "disabled"> {
  moving: boolean;
  setMoving: (moving: boolean) => void;
  onCancel: () => void;
}

function MoveDestination({
  bucket, sourcePrefix, files, moving, setMoving, onCancel, onMoved,
}: MoveDestinationProps) {
  const [destination, setDestination] = useState(sourcePrefix);
  const [listing, setListing] = useState<{ prefix: string; folders: S3Object[]; error?: string } | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const currentListing = listing?.prefix === destination ? listing : null;
  const folderPath = `${bucket}/${destination}`;
  const folderWithoutTrailingSlash = destination.slice(0, -1);
  const parentPrefix = folderWithoutTrailingSlash.slice(0, folderWithoutTrailingSlash.lastIndexOf("/") + 1);

  useEffect(() => {
    let active = true;
    listObjects(bucket, destination, true)
      .then((folders) => {
        if (active) setListing({ prefix: destination, folders });
      })
      .catch((error) => {
        if (active) setListing({ prefix: destination, folders: [], error: String(error) });
      });
    return () => { active = false; };
  }, [bucket, destination]);

  const openFolder = (prefix: string) => {
    setMoveError(null);
    setListing(null);
    setDestination(prefix);
  };

  const handleMove = async () => {
    if (moving || !files.length || destination === sourcePrefix || !currentListing || currentListing.error) return;
    setMoving(true);
    setMoveError(null);
    try {
      const failures = await invoke<MoveFailure[]>("move_files", {
        bucket,
        sourcePrefix,
        destinationPrefix: destination,
        files,
      });
      onMoved(destination, files, failures);
    } catch (error) {
      setMoveError(String(error));
    } finally {
      setMoving(false);
    }
  };

  return (
    <DialogContent className={moving ? "[&>button]:hidden" : undefined}>
      <DialogHeader>
        <DialogTitle>Move to folder</DialogTitle>
        <DialogDescription>
          Choose where to move {files.length} {files.length === 1 ? "file" : "files"}.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8 shrink-0"
            aria-label="Go to parent folder"
            disabled={moving || !destination}
            onClick={() => openFolder(parentPrefix)}
          >
            <ArrowUp className="h-4 w-4" />
          </Button>
          <p className="min-w-0 break-all text-sm font-medium" aria-live="polite">{folderPath}</p>
        </div>

        <div className="h-52 overflow-y-auto rounded-md border p-1" aria-busy={!currentListing}>
          {!currentListing ? (
            <p className="p-3 text-sm text-muted-foreground" role="status">Loading folders…</p>
          ) : currentListing.error ? (
            <p className="p-3 text-sm text-red-700" role="alert">{currentListing.error}</p>
          ) : currentListing.folders.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">No subfolders</p>
          ) : (
            <ul>
              {currentListing.folders.map((folder) => (
                <li key={folder.key}>
                  <Button
                    variant="ghost"
                    className="w-full justify-start gap-2 px-2"
                    disabled={moving}
                    onClick={() => openFolder(destination + folder.key)}
                  >
                    <Folder className="h-4 w-4 shrink-0 text-blue-600" />
                    <span className="min-w-0 truncate" title={folder.key}>{folder.key.slice(0, -1) || "/"}</span>
                    <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-gray-400" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {moveError && <p className="text-sm text-red-700" role="alert">{moveError}</p>}
      </div>

      <DialogFooter>
        <Button variant="outline" disabled={moving} onClick={onCancel}>Cancel</Button>
        <Button
          disabled={moving || !files.length || !currentListing || !!currentListing.error || destination === sourcePrefix}
          onClick={handleMove}
        >
          {moving ? "Moving…" : "Move here"}
        </Button>
      </DialogFooter>
      <p className="sr-only" role="status">{moving ? "Moving selected files" : ""}</p>
    </DialogContent>
  );
}
