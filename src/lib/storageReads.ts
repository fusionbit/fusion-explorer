import { cachedThumbnail, setThumbnailSession } from "./thumbnail.ts";
import { invoke } from "@tauri-apps/api/core";
import type { S3Bucket, S3Object } from "../store/explorerStore";
import { ReadCache } from "./readCache.ts";

const buckets = new ReadCache<S3Bucket[]>({ ttl: 60_000, capacity: 1, weight: () => 1 });
const listings = new ReadCache<S3Object[]>({
  ttl: 60_000, capacity: 50_000, weight: rows => Math.max(250, rows.length),
});

export const previewLimit = 8 * 1024 * 1024;
const previews = new ReadCache<Blob>({
  ttl: 10 * 60_000, capacity: 64 * 1024 * 1024, weight: blob => Math.max(16384, blob.size),
});

export function resetReads() {
  setThumbnailSession();
  queuedThumbnails.clear();
  buckets.invalidate();
  listings.invalidate();
  previews.invalidate();
}

export function listBuckets() {
  return buckets.read("buckets", () => invoke<S3Bucket[]>("list_buckets"));
}

export function listObjects(bucket: string, prefix: string, foldersOnly = false) {
  // Folder-only requests paginate beyond the main view's first page.
  return listings.read(JSON.stringify([bucket, prefix, foldersOnly]), () =>
    invoke<S3Object[]>("list_objects", { bucket, prefix, foldersOnly }));
}

// Writes can create or remove implicit parent folders and affect entire subtrees.
export function invalidateListings(bucket: string, prefix?: string) {
  listings.invalidate(key => {
    const [name, path] = JSON.parse(key);
    return name === bucket && (prefix === undefined || prefix === path);
  });
}

function objectVersion(bucket: string, prefix: string, object: S3Object) {
  return JSON.stringify([bucket, prefix + object.key, object.e_tag, object.last_modified, object.size]);
}

export function thumbnailBlob(bucket: string, prefix: string, object: S3Object) {
  const original = () => previewBlob(bucket, prefix, object);
  if (!object.e_tag) return original();
  return cachedThumbnail(objectVersion(bucket, prefix, object), original);
}

export function previewBlob(bucket: string, prefix: string, object: S3Object) {
  const key = prefix + object.key;
  const load = async () => {
    const bytes = await invoke<ArrayBuffer>("preview_bytes", { bucket, key });
    const ext = key.split(".").pop()?.toLowerCase();
    return new Blob([bytes], { type: ext === "svg" ? "image/svg+xml" : "" });
  };
  if (!object.e_tag) return load();
  return previews.read(objectVersion(bucket, prefix, object), load);
}

// An explicit preview bypasses this queue and can share a running thumbnail read.
const queuedThumbnails = new Set<() => Promise<void>>();
let running = 0;

function drainThumbnails() {
  for (const task of queuedThumbnails) {
    if (running >= 4) break;
    queuedThumbnails.delete(task);
    running++;
    task().finally(() => {
      running--;
      drainThumbnails();
    });
  }
}

export function queueThumbnail(task: () => Promise<void>) {
  queuedThumbnails.add(task);
  drainThumbnails();
  return () => queuedThumbnails.delete(task);
}
