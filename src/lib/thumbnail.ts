import { invoke } from "@tauri-apps/api/core";
import { ReadCache } from "./readCache.ts";

// Keep grid images small even after the original preview leaves the memory cache.
const thumbnails = new ReadCache<Blob>({
  ttl: 10 * 60_000, capacity: 16 * 1024 * 1024, weight: blob => Math.max(8192, blob.size),
});
let activeSession: string | undefined;

export function setThumbnailSession(session?: string) {
  if (activeSession && activeSession !== session) {
    void invoke("end_thumbnail_session", { session: activeSession }).catch(() => {});
  }
  activeSession = session;
  thumbnails.invalidate();
}

async function resize(original: Blob): Promise<Blob> {
  const image = new Image();
  image.src = URL.createObjectURL(original);
  try {
    await image.decode();
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    if (!side) throw new Error("Empty image");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(128, side);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.imageSmoothingQuality = "high";
    // Match the grid's square object-cover crop.
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
      side, side, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png"));
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

export function cachedThumbnail(version: string, original: () => Promise<Blob>) {
  const session = activeSession;
  if (!session) return original();

  return thumbnails.read(version, async () => {
    const bytes = await invoke<ArrayBuffer>("read_thumbnail", { session, version }).catch(() => null);
    if (session !== activeSession) throw new Error("Inactive session");
    if (bytes?.byteLength) return new Blob([bytes], { type: "image/png" });

    const source = await original();
    if (session !== activeSession) throw new Error("Inactive session");
    const thumbnail = await resize(source).catch(() => null);
    if (!thumbnail) return source;
    if (session === activeSession) {
      const image = Array.from(new Uint8Array(await thumbnail.arrayBuffer()));
      await invoke("save_thumbnail", { session, version, image }).catch(() => {
        // A full or read-only cache must never prevent viewing an image.
      });
    }
    return thumbnail;
  });
}
