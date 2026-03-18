import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../ui/dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { useExplorerStore, S3Object } from "../../store/explorerStore";

interface RenameDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  object: S3Object | null;
  onSuccess: () => void;
}

export function RenameDialog({ open, onOpenChange, object, onSuccess }: RenameDialogProps) {
  const { selectedBucket, currentPrefix, setIsLoading, setError } = useExplorerStore();

  // Extract just the filename without the path for editing
  const getInitialName = () => {
    if (!object) return "";

    if (object.is_folder) {
      // For folders, get the name without the trailing slash
      const parts = object.key.split('/').filter(Boolean);
      return parts[parts.length - 1] || "";
    }

    return object.key.split('/').pop() || "";
  };

  const [newName, setNewName] = useState(getInitialName());

  // Update name when object changes
  useEffect(() => {
    if (open) {
      setNewName(getInitialName());
    }
  }, [object, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !selectedBucket || !object) return;

    // Check if name actually changed
    const initialName = getInitialName();
    if (newName === initialName) {
      onOpenChange(false);
      return;
    }

    setIsLoading(true);

    try {
      // For folders, we need to add the trailing slash
      const formattedNewName = object.is_folder
        ? `${newName.trim()}/`
        : newName.trim();

      const oldKey = currentPrefix + object.key;
      const newKey = currentPrefix + formattedNewName;

      await invoke("rename_object", {
        bucket: selectedBucket,
        oldKey,
        newKey,
      });

      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename {object?.is_folder ? "Folder" : "File"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="newName">New Name</Label>
            <Input
              id="newName"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
              required
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!newName.trim() || newName === getInitialName()}>
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
