# Fusion Explorer

Fusion Explorer is a desktop file browser for Amazon S3 and Google Cloud Storage.

## Download

- [macOS DMG (Apple Silicon and Intel)](https://github.com/fusionbit/fusion-explorer/releases/latest/download/Fusion-Explorer-macOS.dmg)
- [Windows x64 setup EXE](https://github.com/fusionbit/fusion-explorer/releases/latest/download/Fusion-Explorer-Windows-x64-Setup.exe)

The macOS app is ad-hoc signed and may require approval in Privacy & Security. Windows SmartScreen may warn about the unsigned installer.

Pushes to `main` build both installers. Once both builds succeed, GitHub Actions publishes them on the [latest release page](https://github.com/fusionbit/fusion-explorer/releases/latest) and removes the previous automated desktop release and its tag.

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)
