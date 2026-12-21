import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { ReadCache } from "../src/lib/readCache.ts";
import { invalidateListings, listBuckets, listObjects, previewBlob, queueThumbnail, resetReads } from "../src/lib/storageReads.ts";

globalThis.window = {};
afterEach(() => {
  resetReads();
  clearMocks();
});

test("navigation, search and concurrent callers share reads, with separate folder pages", async () => {
  const calls = [];
  mockIPC((cmd, args) => {
    calls.push([cmd, args]);
    return [];
  });
  await Promise.all([listBuckets(), listBuckets()]);
  await Promise.all([listObjects("a", ""), listObjects("a", "")]);
  await listObjects("a", "");
  await listObjects("a", "", true);
  await listObjects("a", "photos/");
  await listObjects("b", "");
  assert.equal(calls.length, 5);
  assert.equal(calls[2][1].foldersOnly, true);

  invalidateListings("a", "");
  await listObjects("a", "");
  await listObjects("a", "photos/");
  assert.equal(calls.length, 6);
  invalidateListings("a");
  await listObjects("a", "photos/");
  await listObjects("b", "");
  assert.equal(calls.length, 7);
});

test("old session responses cannot replace new reads", async () => {
  const old = Promise.withResolvers();
  let calls = 0;
  mockIPC(() => ++calls === 1 ? old.promise : ["new"]);
  const pending = listObjects("a", "");
  resetReads();
  await listObjects("a", "");
  old.resolve(["old"]);
  await pending;
  assert.deepEqual(await listObjects("a", ""), ["new"]);
  assert.equal(calls, 2);
});

test("thumbnail and preview share bytes until the version or session changes", async () => {
  let calls = 0;
  mockIPC((cmd, { key }) => {
    assert.equal(cmd, "preview_bytes");
    assert.equal(key, "photos/file.jpg");
    return Uint8Array.of(++calls).buffer;
  });
  const load = e_tag => previewBlob("a", "photos/", { key: "file.jpg", size: 1, e_tag });
  const [thumbnail, preview] = await Promise.all([load("v1"), load("v1")]);
  assert.equal(thumbnail, preview);
  assert.equal(await load("v1"), thumbnail);
  assert.equal(calls, 1);
  await load("v2");
  resetReads();
  await load("v2");
  assert.equal(calls, 3);
  await load("");
  await load("");
  assert.equal(calls, 5);
});

test("failed requests are retried", async () => {
  let calls = 0;
  mockIPC(async () => {
    if (++calls === 1) throw Error("offline");
    return [];
  });
  await assert.rejects(listObjects("a", ""), /offline/);
  assert.deepEqual(await listObjects("a", ""), []);
});

test("weighted LRU, oversize entries and expiry", async t => {
  t.mock.timers.enable({ apis: ["Date"] });
  const cache = new ReadCache({ ttl: 100, capacity: 3, weight: n => n });
  await cache.read("a", async () => 1);
  await cache.read("b", async () => 2);
  await cache.read("a", async () => 2);
  await cache.read("c", async () => 2);
  await cache.read("d", async () => 4);
  assert.equal(cache.lookup("b"), undefined);
  assert.equal(cache.lookup("d"), undefined);
  assert.equal(await cache.lookup("a"), 1);
  t.mock.timers.tick(100);
  assert.equal(cache.lookup("a"), undefined);
});

test("thumbnail queue limits concurrency and drops offscreen work", async () => {
  const gate = Promise.withResolvers();
  const started = [];
  const tasks = Array.from({ length: 7 }, (_, n) => queueThumbnail(async () => {
    started.push(n);
    await gate.promise;
  }));
  assert.deepEqual(started, [0, 1, 2, 3]);
  tasks[4]();
  gate.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started, [0, 1, 2, 3, 5, 6]);
});

test("toolbar refresh supersedes older reads and writes invalidate other folders", async () => {
  window.localStorage = { getItem: () => null, setItem: () => {} };
  const { useExplorerStore, refreshAfterWrite } = await import("../src/store/explorerStore.ts");
  const store = useExplorerStore.getState();
  const pending = Promise.withResolvers();
  let calls = 0;
  mockIPC(() => ++calls === 1 ? pending.promise : [calls]);
  store.setSelectedBucket("a");
  const first = store.loadFolder();
  await store.loadFolder(true);
  pending.resolve([1]);
  await first;
  assert.deepEqual(useExplorerStore.getState().objects, [2]);
  store.setCurrentPrefix("photos/");
  await store.loadFolder();
  store.navigateUp();
  await store.loadFolder();
  assert.equal(calls, 3);
  await refreshAfterWrite("a");
  assert.deepEqual(useExplorerStore.getState().objects, [4]);
  await listObjects("a", "photos/");
  assert.equal(calls, 5);
  store.resetSession();
  await listObjects("a", "");
  assert.equal(calls, 6);
});

test("saved thumbnails skip the original download across sessions and isolate versions", async () => {
  const { setThumbnailSession } = await import("../src/lib/thumbnail.ts");
  const { thumbnailBlob } = await import("../src/lib/storageReads.ts");
  let downloads = 0;
  let reads = 0;
  const file = { key: "photo.png", e_tag: "v1", size: 50, last_modified: "10" };
  mockIPC((cmd, args) => {
    if (cmd === "read_thumbnail") {
      reads++;
      if (args.version === JSON.stringify(["bucket", "img/photo.png", "v1", "10", 50])) {
        return Uint8Array.of(1).buffer;
      }
      throw Error("Cache unavailable");
    }
    if (cmd === "preview_bytes") {
      downloads++;
      return Uint8Array.of(2).buffer;
    }
  });
  for (const session of ["first", "second"]) {
    resetReads();
    setThumbnailSession(session);
    const load = () => thumbnailBlob("bucket", "img/", file);
    const [first, second] = await Promise.all([load(), load()]);
    assert.equal(first, second);
    assert.equal(first.type, "image/png");
  }
  assert.equal(downloads, 0);
  assert.equal(reads, 2);
  await thumbnailBlob("bucket", "img/", { ...file, e_tag: "v2" });
  assert.equal(downloads, 1);
  await thumbnailBlob("bucket", "img/", { ...file, e_tag: "" });
  assert.equal(downloads, 2);
  assert.equal(reads, 3);
});

test("a disk lookup finishing after logout cannot download from the next connection", async () => {
  const { setThumbnailSession } = await import("../src/lib/thumbnail.ts");
  const { thumbnailBlob } = await import("../src/lib/storageReads.ts");
  const pending = Promise.withResolvers();
  let downloads = 0;
  mockIPC(cmd => {
    if (cmd === "read_thumbnail") return pending.promise;
    if (cmd === "preview_bytes") downloads++;
  });
  setThumbnailSession("one");
  const old = thumbnailBlob("a", "", { key: "a.png", e_tag: "1" });
  resetReads();
  setThumbnailSession("two");
  pending.resolve(new ArrayBuffer(0));
  await assert.rejects(old, /Inactive session/);
  assert.equal(downloads, 0);
});
