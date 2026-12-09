import { Channel, invoke } from "@tauri-apps/api/core";
import { sep } from "@tauri-apps/api/path";
import { useCredentialStore, type CloudCredentials } from "../store/credentialStore";
import { useExplorerStore, type S3Object } from "../store/explorerStore";
import { useTransferStore } from "../store/transferStore";

interface UploadDestination {
  bucket: string;
  prefix: string;
  credentials: CloudCredentials | null;
}

interface UploadProgress {
  total: number;
  complete: boolean;
}

let latestRefresh = 0;

export async function uploadFiles(paths: string[], { bucket, prefix, credentials }: UploadDestination) {
  const isSameConnection = () => useCredentialStore.getState().credentials === credentials;
  if (!credentials || !isSameConnection() || paths.length === 0) return;

  const { addTransfer, updateTransfer } = useTransferStore.getState();
  const pathSeparator = sep() === "\\" ? /[/\\]/ : "/";
  const files = paths.map((filePath) => ({
    filePath,
    transferId: addTransfer({
      fileName: filePath.split(pathSeparator).filter(Boolean).pop() || filePath,
      type: "upload",
      total: 0,
    }),
  }));
  const region = "region" in credentials ? credentials.region : undefined;
  let uploaded = false;

  for (const { filePath, transferId } of files) {
    if (!isSameConnection()) {
      updateTransfer(transferId, { status: "failed", error: "The storage connection changed before the upload started." });
      continue;
    }

    updateTransfer(transferId, { status: "in_progress" });
    let settled = false;
    let total = 0;
    try {
      const progress = new Channel<UploadProgress>(({ total: size, complete }) => {
        if (settled) return;

        total = size;
        updateTransfer(transferId, complete
          ? { status: "completed", loaded: size, total: size }
          : { total: size });
      });
      await invoke("upload_file", { bucket, prefix, filePath, region, progress });
      updateTransfer(transferId, { status: "completed", loaded: total });
      uploaded = true;
    } catch (err) {
      updateTransfer(transferId, {
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      settled = true;
    }
  }

  const isCurrentFolder = () => {
    const state = useExplorerStore.getState();
    return isSameConnection() && state.selectedBucket === bucket && state.currentPrefix === prefix;
  };

  if (!uploaded || !isCurrentFolder()) return;

  const refresh = ++latestRefresh;
  try {
    const objects = await invoke<S3Object[]>("list_objects", { bucket, prefix });
    if (refresh === latestRefresh && isCurrentFolder()) useExplorerStore.getState().setObjects(objects);
  } catch (err) {
    if (refresh === latestRefresh && isCurrentFolder()) {
      useExplorerStore.getState().setError(err instanceof Error ? err.message : String(err));
    }
  }
}
