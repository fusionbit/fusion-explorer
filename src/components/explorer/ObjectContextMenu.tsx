import React, { useState } from "react";
import {
  ContextMenu as ContextMenuRoot,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  ContextMenuSeparator,
} from "../ui/context-menu";
import { useCredentialStore } from "../../store/credentialStore";
import { useExplorerStore, S3Object } from "../../store/explorerStore";
import { invoke } from "@tauri-apps/api/core";
import { save, confirm } from "@tauri-apps/plugin-dialog";
import { Download, Trash2, Copy, Link as LinkIcon, Info, Edit, Eye } from "lucide-react";
import { RenameDialog } from "../dialogs/RenameDialog";
import { FilePreviewDialog } from "../dialogs/FilePreviewDialog";

interface ObjectContextMenuProps {
  children: React.ReactNode;
  object: S3Object;
  onRefresh: () => void;
}

export function ObjectContextMenu({ children, object, onRefresh }: ObjectContextMenuProps) {
  const { selectedBucket, currentPrefix, setIsLoading, setError, toggleObjectSelection, selectedObjects } = useExplorerStore();
  const isAws = useCredentialStore(state => state.credentials?.provider === "aws" && !state.credentials.endpoint_url);
  const [isRenameOpen, setIsRenameOpen] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  const isSelected = selectedObjects.has(object.key);

  const handleOpenChange = (open: boolean) => {
    // If we right click an unselected item, select it first
    if (open && !isSelected) {
      useExplorerStore.getState().clearSelection();
      toggleObjectSelection(object.key, false);
    }
  };

  const handleDownload = async () => {
    if (!selectedBucket || object.is_folder) return;

    try {
      const defaultName = object.key.split('/').pop() || object.key;
      const savePath = await save({
        defaultPath: defaultName,
      });

      if (!savePath) return;

      setIsLoading(true);
      await invoke('download_file', {
        bucket: selectedBucket,
        key: currentPrefix + object.key,
        downloadPath: savePath
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedBucket) return;

    // Determine what to delete (could be multiple if this item is part of a selection)
    const keysToDelete = isSelected && selectedObjects.size > 1
      ? Array.from(selectedObjects).map(key => currentPrefix + key)
      : [currentPrefix + object.key];

    const confirmed = await confirm(`Are you sure you want to delete ${keysToDelete.length} item(s)?`, { title: 'Fusion Explorer', kind: 'warning' });
    if (!confirmed) {
      return;
    }

    setIsLoading(true);
    try {
      await invoke('delete_objects', {
        bucket: selectedBucket,
        keys: keysToDelete
      });
      useExplorerStore.getState().clearSelection();
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  };

  const copyKey = () => {
    navigator.clipboard.writeText(currentPrefix + object.key);
  };

  const copyARN = () => {
    if (!selectedBucket) return;
    navigator.clipboard.writeText(`arn:aws:s3:::${selectedBucket}/${currentPrefix}${object.key}`);
  };

  return (
    <>
      <ContextMenuRoot onOpenChange={handleOpenChange}>
        <ContextMenuTrigger asChild>
          {children}
        </ContextMenuTrigger>
        <ContextMenuContent className="w-64">
          {!object.is_folder && (
            <>
              <ContextMenuItem onClick={() => setIsPreviewOpen(true)}>
                <Eye className="mr-2 h-4 w-4" />
                <span>Preview</span>
              </ContextMenuItem>
              <ContextMenuItem onClick={handleDownload}>
                <Download className="mr-2 h-4 w-4" />
                <span>Download</span>
              </ContextMenuItem>
            </>
          )}

          <ContextMenuItem onClick={() => setIsRenameOpen(true)}>
            <Edit className="mr-2 h-4 w-4" />
            <span>Rename</span>
          </ContextMenuItem>

          {!object.is_folder && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onClick={copyKey}>
                <Copy className="mr-2 h-4 w-4" />
                <span>Copy Key</span>
              </ContextMenuItem>
              {isAws && <ContextMenuItem onClick={copyARN}>
                <LinkIcon className="mr-2 h-4 w-4" />
                <span>Copy ARN</span>
              </ContextMenuItem>}
            </>
          )}

          <ContextMenuSeparator />

          <ContextMenuItem onClick={handleDelete} className="text-red-600 focus:bg-red-50 focus:text-red-600">
            <Trash2 className="mr-2 h-4 w-4" />
            <span>Delete{isSelected && selectedObjects.size > 1 ? ` (${selectedObjects.size} items)` : ''}</span>
          </ContextMenuItem>

          {!object.is_folder && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem disabled>
                <Info className="mr-2 h-4 w-4" />
                <span>Properties</span>
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenuRoot>

      <RenameDialog
        open={isRenameOpen}
        onOpenChange={setIsRenameOpen}
        object={object}
        onSuccess={() => {
          useExplorerStore.getState().clearSelection();
          onRefresh();
        }}
      />

      <FilePreviewDialog
        open={isPreviewOpen}
        onOpenChange={setIsPreviewOpen}
        object={object}
      />
    </>
  );
}
