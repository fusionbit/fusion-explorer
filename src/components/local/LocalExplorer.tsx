import { useEffect, useState } from "react";
import { invoke, Channel } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  CloudUpload,
  Folder,
  File,
  HardDrive,
  RefreshCw,
  Copy,
  FolderInput,
  Loader2,
} from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { useCredentialStore } from "../../store/credentialStore";
import { refreshAfterWrite, type S3Bucket } from "../../store/explorerStore";
import { useTransferStore } from "../../store/transferStore";
import { formatBytes } from "../../utils/formatters";

export interface LocalDrive {
  path: string;
  name: string;
  external: boolean;
  total: number;
  available: number;
}
interface LocalEntry {
  path: string;
  name: string;
  directory: boolean;
  supported: boolean;
  size: number;
}
export interface LocalTransferRequest {
  drive: LocalDrive;
  paths: string[];
  mode: "copy" | "move" | "clone";
  detected?: boolean;
}
interface LocalProgress {
  completed: number;
  failed: number;
  bytes: number;
  current: string;
}
interface LocalResult {
  completed: number;
  failed: number;
  bytes: number;
  errors: string[];
}

export function useLocalDrives(enabled: boolean) {
  const [drives, setDrives] = useState<LocalDrive[]>([]);
  const [detected, setDetected] = useState<LocalDrive[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let previous: Set<string> | null = null;
    const attached = new Set<string>();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await invoke<LocalDrive[]>("list_local_drives");
        if (!active) return;
        const current = new Set(next.map((drive) => drive.path));
        for (const path of attached)
          if (!current.has(path)) attached.delete(path);
        const added = next.filter(
          (drive) =>
            !previous?.has(drive.path) && (drive.external || previous !== null),
        );
        for (const drive of added) attached.add(drive.path);
        const classified = next.map((drive) => ({
          ...drive,
          external: drive.external || attached.has(drive.path),
        }));
        setDrives(classified);
        setError("");
        setDetected((queue) => [
          ...queue.filter((drive) => current.has(drive.path)),
          ...added,
        ]);
        previous = current;
      } catch (err) {
        if (active) setError(String(err));
      } finally {
        if (active) timer = setTimeout(poll, 2000);
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
      setDetected([]);
    };
  }, [enabled]);
  return {
    drives,
    detected,
    error,
    dismiss: () => setDetected((queue) => queue.slice(1)),
  };
}

export function LocalExplorer({
  drive,
  onTransfer,
}: {
  drive: LocalDrive;
  onTransfer: (request: LocalTransferRequest) => void;
}) {
  const [folders, setFolders] = useState([
    { path: drive.path, name: drive.name },
  ]);
  const [entries, setEntries] = useState<LocalEntry[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const path = folders[folders.length - 1].path;
  const active = useTransferStore((state) =>
    Object.values(state.transfers).some(
      (item) =>
        (item.type === "move" ||
          item.type === "clone" ||
          item.type === "copy") &&
        (item.status === "pending" || item.status === "in_progress"),
    ),
  );
  useEffect(() => {
    if (!active) setRevision((value) => value + 1);
  }, [active]);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setEntries([]);
    setSelected(new Set());
    setSearch("");
    setError("");
    invoke<LocalEntry[]>("list_local_folder", { root: drive.path, path })
      .then((items) => {
        if (current) setEntries(items);
      })
      .catch((err) => {
        if (current) setError(String(err));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [drive.path, path, revision]);
  const visible = entries.filter((item) =>
    item.name.toLowerCase().includes(search.toLowerCase()),
  );
  const transfer = (mode: LocalTransferRequest["mode"]) =>
    onTransfer({ drive, paths: [...selected], mode });
  const toggle = (item: LocalEntry) => {
    if (!item.supported) return;
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(item.path)) next.delete(item.path);
      else next.add(item.path);
      return next;
    });
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b bg-gray-50 p-3">
        <Button
          variant="outline"
          size="icon"
          aria-label="Go to parent folder"
          disabled={folders.length === 1}
          onClick={() => setFolders((items) => items.slice(0, -1))}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <HardDrive className="h-5 w-5 shrink-0 text-blue-600" />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold truncate" title={path}>
            {folders.map((folder) => folder.name).join(" / ")}
          </div>
          <div className="text-xs text-gray-500 truncate">
            {drive.total > 0
              ? formatBytes(drive.available) + " available"
              : path}
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh folder"
          onClick={() => setRevision((value) => value + 1)}
        >
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 p-3 border-b">
        <Button
          size="sm"
          disabled={active || selected.size === 0}
          onClick={() => transfer("copy")}
        >
          <CloudUpload className="h-4 w-4 mr-2" />
          Copy to cloud
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={active || selected.size === 0}
          onClick={() => transfer("move")}
        >
          <FolderInput className="h-4 w-4 mr-2" />
          Move to cloud
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={active}
          onClick={() => transfer("clone")}
        >
          <Copy className="h-4 w-4 mr-2" />
          Clone drive
        </Button>
        <Input
          className="h-8 max-w-48 ml-auto"
          placeholder="Search this folder"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <div className="flex-1 overflow-auto">
        {error ? (
          <p role="alert" className="m-4 text-sm text-red-700">
            {error}
          </p>
        ) : loading ? (
          <p className="m-4 text-sm text-gray-500 flex gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading folder…
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-gray-50 text-xs text-gray-600 border-b">
              <tr>
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all visible items"
                    checked={
                      visible.some((item) => item.supported) &&
                      visible
                        .filter((item) => item.supported)
                        .every((item) => selected.has(item.path))
                    }
                    onChange={(event) =>
                      setSelected((previous) => {
                        const next = new Set(previous);
                        visible
                          .filter((item) => item.supported)
                          .forEach((item) =>
                            event.target.checked
                              ? next.add(item.path)
                              : next.delete(item.path),
                          );
                        return next;
                      })
                    }
                  />
                </th>
                <th className="p-3">Name</th>
                <th className="p-3 w-28">Size</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((item) => (
                <tr
                  key={item.path}
                  className={
                    selected.has(item.path)
                      ? "bg-blue-50 border-b"
                      : "hover:bg-gray-50 border-b"
                  }
                >
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={"Select " + item.name}
                      disabled={!item.supported}
                      checked={selected.has(item.path)}
                      onChange={() => toggle(item)}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <button
                      className="flex items-center gap-2 text-left max-w-full"
                      disabled={!item.supported}
                      onClick={() =>
                        item.directory
                          ? setFolders((items) => [...items, item])
                          : toggle(item)
                      }
                    >
                      {item.directory ? (
                        <Folder className="h-4 w-4 text-blue-500 shrink-0" />
                      ) : (
                        <File className="h-4 w-4 text-gray-400 shrink-0" />
                      )}
                      <span className="break-all">{item.name}</span>
                      {!item.supported && (
                        <span className="text-xs text-gray-400">
                          (unsupported)
                        </span>
                      )}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-gray-500 whitespace-nowrap">
                    {item.directory ? "—" : formatBytes(item.size)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!loading && !error && visible.length === 0 && (
          <p className="p-6 text-sm text-gray-500 text-center">
            No items found
          </p>
        )}
      </div>
      <div className="border-t p-3 text-xs text-gray-500">
        {entries.length} items · {selected.size} selected
      </div>
    </div>
  );
}

export function LocalTransferDialog({
  request,
  onClose,
}: {
  request: LocalTransferRequest;
  onClose: () => void;
}) {
  const { profiles, activeProfile } = useCredentialStore();
  const [profile, setProfile] = useState(
    activeProfile || profiles[0]?.name || "",
  );
  const [buckets, setBuckets] = useState<S3Bucket[]>([]);
  const [bucket, setBucket] = useState("");
  const [prefix, setPrefix] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [starting, setStarting] = useState(false);
  const active = useTransferStore((state) =>
    Object.values(state.transfers).some(
      (item) =>
        ["move", "copy", "clone"].includes(item.type) &&
        ["pending", "in_progress"].includes(item.status),
    ),
  );
  const { mode, drive, detected } = request;
  const title =
    mode === "clone"
      ? "Clone drive to cloud"
      : mode === "move"
        ? "Move to cloud"
        : "Copy to cloud";
  const [folder] = useState(
    () =>
      (mode === "clone"
        ? drive.name.replace(/[/\\]/g, "-").trim() || "Drive"
        : mode === "move"
          ? "Moved files"
          : "Copied files") +
      "-" +
      new Date().toISOString().slice(0, 10) +
      "-" +
      crypto.randomUUID(),
  );
  const destination =
    (prefix.trim().replace(/^\/+|\/+$/g, "")
      ? prefix.trim().replace(/^\/+|\/+$/g, "") + "/"
      : "") +
    folder +
    "/";
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    setBuckets([]);
    setBucket("");
    invoke<S3Bucket[]>("list_profile_buckets", { profile })
      .then((items) => {
        if (current) {
          setBuckets(items);
          setBucket(items[0]?.name || "");
        }
      })
      .catch((err) => {
        if (current) setError(String(err));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [profile]);
  const start = () => {
    if (starting || active || !bucket || (mode === "move" && !confirmed))
      return;
    setStarting(true);
    const { addTransfers, updateTransfer } = useTransferStore.getState();
    const [id] = addTransfers([
      {
        fileName: drive.name + " → " + bucket + "/" + destination,
        type: mode,
        total: 0,
      },
    ]);
    updateTransfer(id, { status: "in_progress", detail: "Preparing files…" });
    const progress = new Channel<LocalProgress>((payload) => {
      updateTransfer(id, {
        loaded: payload.bytes,
        detail: `${payload.completed} transferred · ${payload.failed} failed · ${formatBytes(payload.bytes)} · ${payload.current}`,
      });
    });
    void invoke<LocalResult>("transfer_local_paths", {
      profile,
      bucket,
      prefix: destination,
      root: drive.path,
      paths: request.paths,
      cloneDrive: mode === "clone",
      moveFiles: mode === "move",
      progress,
    })
      .then(async (result) => {
        updateTransfer(id, {
          status: result.failed ? "failed" : "completed",
          loaded: result.bytes,
          detail: `${result.completed} transferred · ${result.failed} failed · ${formatBytes(result.bytes)}`,
          error:
            result.errors.join("\n") +
            (result.failed > result.errors.length
              ? `\n… and ${result.failed - result.errors.length} more errors.`
              : ""),
        });
        if (useCredentialStore.getState().activeProfile === profile)
          await refreshAfterWrite(bucket);
      })
      .catch((err) =>
        updateTransfer(id, { status: "failed", error: String(err) }),
      );
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {detected
              ? `${drive.name} was just connected. Would you like to clone it to a cloud drive?`
              : mode === "clone"
                ? `Upload files and folders from ${drive.name}, preserving the directory structure.`
                : `Transfer ${request.paths.length} selected items from ${drive.name}.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <label className="block font-medium">
            Cloud connection
            <select
              className="mt-1 w-full rounded-md border bg-white p-2"
              value={profile}
              onChange={(event) => setProfile(event.target.value)}
            >
              {profiles.map((item) => (
                <option value={item.name} key={item.name}>
                  {item.name} ·{" "}
                  {item.provider === "aws" ? "AWS S3" : "Google Cloud"}
                </option>
              ))}
            </select>
          </label>
          <label className="block font-medium">
            Destination bucket
            <select
              className="mt-1 w-full rounded-md border bg-white p-2"
              disabled={loading || !buckets.length}
              value={bucket}
              onChange={(event) => setBucket(event.target.value)}
            >
              {!buckets.length && (
                <option>
                  {loading ? "Loading buckets…" : "No buckets available"}
                </option>
              )}
              {buckets.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block font-medium">
            Parent folder (optional)
            <Input
              className="mt-1"
              placeholder="Backups"
              value={prefix}
              onChange={(event) => setPrefix(event.target.value)}
            />
          </label>
          <div className="rounded-md bg-blue-50 p-3 text-xs text-blue-800 break-all">
            Destination: {bucket || "Bucket"}/{destination}
          </div>
          {mode === "clone" && (
            <p className="text-xs text-gray-500">
              Files are copied individually. Unreadable paths, links and special
              files are reported; other mounted drives are excluded.
            </p>
          )}
          {mode === "move" && (
            <label className="flex gap-2 text-sm text-amber-800">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              Remove local files after their cloud uploads succeed. Failed or
              changed files will be kept.
            </label>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          {active && (
            <p className="text-xs text-gray-500">
              A local drive transfer is already running.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {detected ? "Not now" : "Cancel"}
          </Button>
          <Button
            disabled={
              loading ||
              !bucket ||
              !!error ||
              starting ||
              active ||
              (mode === "move" && !confirmed)
            }
            onClick={start}
          >
            <CloudUpload className="h-4 w-4 mr-2" />
            {mode === "clone"
              ? "Clone now"
              : mode === "move"
                ? "Move now"
                : "Copy now"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
