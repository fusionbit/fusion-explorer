# Fusion Explorer

Fusion Explorer is a desktop file browser for Amazon S3 and Google Cloud Storage.

## Download

- [macOS DMG (Apple Silicon and Intel)](https://github.com/fusionbit/fusion-explorer/releases/latest/download/Fusion-Explorer-macOS.dmg)
- [Windows x64 setup EXE](https://github.com/fusionbit/fusion-explorer/releases/latest/download/Fusion-Explorer-Windows-x64-Setup.exe)

The macOS app is ad-hoc signed and may require approval in Privacy & Security. Windows SmartScreen may warn about the unsigned installer.

Pushes to `main` build both installers. Once both builds succeed, GitHub Actions publishes them on the [latest release page](https://github.com/fusionbit/fusion-explorer/releases/latest) and removes the previous automated desktop release and its tag.

## Browsing and bandwidth

Bucket and folder listings are reused for up to 60 seconds. Search shares the root listings. Refresh requests a fresh listing for the current folder. Successful uploads, moves, renames, deletes and folder creation invalidate listings for that bucket.

Grid previews are optional. When enabled, visible images up to 8 MiB load four at a time. The first grid load transfers the original image and saves an encrypted square PNG up to 128 × 128 pixels in the local app cache for objects with an ETag. Open Preview manually for larger images. Image and text previews up to 8 MiB with an ETag share a 64 MiB in-memory cache for up to 10 minutes. A changed ETag, size or modification time in a new listing causes a fresh read. Downloads, PDFs, audio, video and larger previews bypass this cache.

Signing out, switching profiles or closing the app clears the in-memory caches. Saved thumbnails survive restarts and are scoped to the profile, credentials, bucket, path and object version. The disk cache holds up to 128 MiB or 8,192 thumbnails across profiles, evicting least recently used entries in batches. The OS may also reclaim cache space. On the Profiles screen, **Clear thumbnail cache** removes all saved thumbnails on this device. Deleting a profile also attempts to remove its thumbnails.

The app still requests fresh listings after restart. Opening a full preview may download the original again even when its thumbnail is available.

Run the cache tests with Node 24 using `node --test tests/*.test.mjs`.

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)
