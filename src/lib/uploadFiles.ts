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

type UploadEntry = { relativePath: string } & (
  | { kind: "file"; filePath: string }
  | { kind: "emptyFolder" }
  | { kind: "failed"; error: string }
);

let latestRefresh = 0;

export async function uploadFiles(paths: string[], { bucket, prefix, credentials }: UploadDestination) {
  const isSameConnection = () => useCredentialStore.getState().credentials === credentials;
  if (!credentials || !isSameConnection() || paths.length === 0) return;

  const { addTransfers, updateTransfer } = useTransferStore.getState();
  let entries: UploadEntry[];
  try {
    entries = await invoke<UploadEntry[]>("prepare_uploads", { paths });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const pathSeparator = sep() === "\\" ? /[/\\]/ : "/";
    entries = paths.map((path) => ({
      kind: "failed",
      relativePath: path.split(pathSeparator).filter(Boolean).pop() || path,
      error,
    }));
  }

  const transferIds = addTransfers(entries.map((entry) => ({
    fileName: entry.kind === "emptyFolder" ? `${entry.relativePath}/` : entry.relativePath,
    type: "upload",
    total: 0,
  })));
  const region = "region" in credentials ? credentials.region : undefined;
  let uploaded = false;

  for (const [index, entry] of entries.entries()) {
    const transferId = transferIds[index];
    if (entry.kind === "failed") {
      updateTransfer(transferId, { status: "failed", error: entry.error });
      continue;
    }
    if (!isSameConnection()) {
      updateTransfer(transferId, { status: "failed", error: "The storage connection changed before the upload started." });
      continue;
    }

    updateTransfer(transferId, { status: "in_progress" });
    let settled = false;
    let total = 0;
    try {
      const nameStart = entry.relativePath.lastIndexOf("/") + 1;
      const objectPrefix = prefix + entry.relativePath.slice(0, nameStart);
      if (entry.kind === "emptyFolder") {
        await invoke("create_folder", {
          bucket,
          prefix: objectPrefix,
          folderName: entry.relativePath.slice(nameStart),
        });
      } else {
        const progress = new Channel<UploadProgress>(({ total: size, complete }) => {
          if (settled) return;

          total = size;
          updateTransfer(transferId, complete
            ? { status: "completed", loaded: size, total: size }
            : { total: size });
        });
        await invoke("upload_file", { bucket, prefix: objectPrefix, filePath: entry.filePath, region, progress });
      }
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
