# AWS S3 File Explorer — Full Project Plan

**Stack:** Tauri 2.x + React 18 + TypeScript
**Auth:** Manual AWS credentials (Access Key + Secret Key)
**Target Platforms:** macOS (ARM + Intel) · Windows (x64)
**Scope:** Full-featured desktop application

---

## 1. Project Overview

A native desktop file explorer for AWS S3, built with Tauri (Rust backend) and React (frontend). It mirrors the experience of a traditional OS file explorer — but operates entirely on S3 buckets. Credentials are entered once and stored securely in the OS keychain via Tauri's secure storage API.

---

## 2. Tech Stack Rationale

| Layer | Technology | Why |
|---|---|---|
| Desktop shell | Tauri 2.x | Lightweight (~10MB), uses OS WebView, no Chromium bundled |
| Backend / S3 logic | Rust (`aws-sdk-s3`) | Native performance, memory-safe, official AWS SDK |
| Frontend | React 18 + TypeScript | Component-based UI, strong typing |
| Styling | Tailwind CSS + shadcn/ui | Rapid, consistent, accessible UI |
| State management | Zustand | Lightweight, no boilerplate |
| Build / bundler | Vite | Fast HMR, optimized builds |
| Secure storage | Tauri `keyring` plugin | OS keychain integration (macOS Keychain / Windows Credential Manager) |
| Icons | Lucide React | Clean, consistent icon set |

---

## 3. Core Features — Full Feature List

### 3.1 Authentication & Connection
- Manual AWS credential entry (Access Key ID + Secret Access Key)
- Region selector (all AWS regions supported)
- Optional custom S3-compatible endpoint (e.g., MinIO, Cloudflare R2)
- Credentials stored securely in OS keychain — never in plaintext
- Multiple credential profiles (save & switch between accounts)
- Connection status indicator with error feedback

### 3.2 Bucket Management
- List all S3 buckets for the account
- Create new buckets (with region selection and naming validation)
- Delete buckets (with confirmation dialog + non-empty bucket warning)
- View bucket metadata: region, creation date, versioning status
- Copy bucket ARN to clipboard
- Bucket-level context menu

### 3.3 File & Folder Browsing
- Tree-view sidebar (folder hierarchy) + main panel (file grid/list)
- Navigate into "folders" (S3 prefixes) via double-click or breadcrumb trail
- Breadcrumb navigation bar (click any segment to jump back)
- Back / Forward / Up navigation buttons
- Toggle between List view and Grid (icon) view
- Sort by: name, size, last modified, type
- Column resizing in list view

### 3.4 File Operations
- **Upload:** single file, multiple files, entire folder (recursive)
- **Download:** single file, multi-select download, folder download (as ZIP)
- **Delete:** single or multi-select, with confirmation prompt
- **Rename:** in-place rename with S3 copy + delete (with progress)
- **Move:** drag-and-drop within same bucket or across buckets
- **Copy:** copy objects to another prefix or bucket
- **Create folder:** creates a zero-byte prefix object (standard S3 pattern)
- **Duplicate:** copy object within same prefix with a new name

### 3.5 Upload / Download Experience
- Drag-and-drop files from OS into the app to upload
- Drag-and-drop files from the app to OS desktop to download
- Multi-file transfer queue with progress bars per file
- Overall transfer speed and ETA display
- Pause, resume, and cancel individual transfers
- Multipart upload for files > 100 MB (configurable threshold)
- Background transfers (continue transfers while browsing)
- Transfer history panel (last 50 operations, success/fail status)

### 3.6 Search & Filtering
- Search bar with real-time prefix filtering within current folder
- Global search across entire bucket (S3 LIST with prefix scan)
- Filter by: file type, size range, last modified date range
- Search results panel with direct navigation to file location

### 3.7 File Preview
- In-app preview for:
  - Images (JPEG, PNG, GIF, WebP, SVG)
  - Text files (TXT, JSON, CSV, YAML, XML, Markdown)
  - PDF (via embedded WebView renderer)
  - Audio / Video (via HTML5 `<video>` / `<audio>` tags)
- Preview pane on right side (toggleable) or full-screen modal
- Syntax highlighting for code/config files

### 3.8 File Information & Metadata
- Properties panel: key, size, ETag, storage class, last modified, content type
- View and edit custom S3 object metadata (user-defined key-value pairs)
- View and edit object tags (S3 tagging)
- Storage class indicator: STANDARD, INTELLIGENT_TIERING, GLACIER, etc.
- Change storage class on existing objects

### 3.9 Presigned URLs
- Generate presigned GET URLs (configurable expiry: 15 min to 7 days)
- Generate presigned PUT URLs for upload sharing
- One-click copy to clipboard
- QR code generation for mobile sharing (optional)

### 3.10 Access Control & Permissions
- View object ACL (public-read, private, etc.)
- Toggle object public/private access (where bucket policy allows)
- View bucket-level ACL and policy (read-only display)
- Object lock / legal hold status display

### 3.11 Versioning Support
- Toggle versioning history panel per file
- List all versions of an object with timestamps and size
- Download a specific version
- Restore a previous version (copy version to current)
- Delete a specific version (permanent) or add delete marker

### 3.12 Clipboard & Multi-Selection
- Click + Shift-click for range selection
- Click + Cmd/Ctrl-click for individual multi-select
- Select All (Cmd/Ctrl + A)
- Context menu on right-click with all relevant actions
- Keyboard shortcuts for all common operations

### 3.13 Settings & Preferences
- Theme: Light / Dark / System
- Default download location
- Transfer concurrency settings (1–10 parallel uploads/downloads)
- Multipart upload chunk size
- Default S3 region
- Auto-refresh interval for directory listing
- Date/time format and timezone display

---

## 4. Application Architecture

```
aws-s3-explorer/
├── src-tauri/                  # Rust backend
│   ├── src/
│   │   ├── main.rs             # Tauri app entry point
│   │   ├── commands/
│   │   │   ├── auth.rs         # Credential management (keyring)
│   │   │   ├── buckets.rs      # Bucket CRUD operations
│   │   │   ├── objects.rs      # Object list, get, put, delete, copy
│   │   │   ├── transfer.rs     # Upload/download with progress events
│   │   │   ├── presigned.rs    # Presigned URL generation
│   │   │   └── versions.rs     # Object versioning
│   │   └── state.rs            # App-wide Rust state (S3 client handle)
│   ├── Cargo.toml
│   └── tauri.conf.json
│
├── src/                        # React frontend
│   ├── components/
│   │   ├── layout/
│   │   │   ├── Sidebar.tsx         # Bucket tree + folder tree
│   │   │   ├── Toolbar.tsx         # Nav buttons, breadcrumbs, view toggle
│   │   │   ├── StatusBar.tsx       # Transfer status, item count
│   │   │   └── PreviewPane.tsx     # Right-side file preview
│   │   ├── explorer/
│   │   │   ├── FileGrid.tsx        # Icon/grid view
│   │   │   ├── FileList.tsx        # Sortable list/table view
│   │   │   ├── FileItem.tsx        # Individual file/folder item
│   │   │   ├── Breadcrumb.tsx      # Path navigation bar
│   │   │   └── ContextMenu.tsx     # Right-click menu
│   │   ├── dialogs/
│   │   │   ├── CredentialDialog.tsx
│   │   │   ├── CreateBucketDialog.tsx
│   │   │   ├── CreateFolderDialog.tsx
│   │   │   ├── RenameDialog.tsx
│   │   │   ├── DeleteConfirmDialog.tsx
│   │   │   ├── PresignedUrlDialog.tsx
│   │   │   ├── PropertiesDialog.tsx
│   │   │   └── VersionHistoryDialog.tsx
│   │   ├── transfer/
│   │   │   ├── TransferQueue.tsx   # Active transfers panel
│   │   │   ├── TransferItem.tsx    # Individual transfer row
│   │   │   └── TransferHistory.tsx
│   │   └── settings/
│   │       └── SettingsPanel.tsx
│   ├── store/
│   │   ├── explorerStore.ts    # Current path, selected items, view mode
│   │   ├── transferStore.ts    # Upload/download queue & history
│   │   └── credentialStore.ts  # Active profile / connection state
│   ├── hooks/
│   │   ├── useS3.ts            # Tauri command wrappers
│   │   ├── useTransfer.ts      # Transfer queue management
│   │   └── useDragDrop.ts      # Drag-and-drop handlers
│   ├── utils/
│   │   ├── formatters.ts       # File size, date formatting
│   │   ├── fileTypes.ts        # MIME → icon mapping
│   │   └── s3Paths.ts          # S3 key parsing utilities
│   ├── App.tsx
│   └── main.tsx
│
├── package.json
├── vite.config.ts
├── tailwind.config.ts
└── tsconfig.json
```

---

## 5. UI Layout Wireframe

```
┌─────────────────────────────────────────────────────────────────────────┐
│  [←] [→] [↑]  my-bucket / images / 2024 /        [🔍 Search]  [≡] [⊞] │  ← Toolbar
├──────────────────┬──────────────────────────────────┬────────────────────┤
│  BUCKETS         │  Name           Size    Modified  │  PREVIEW           │
│  ├ my-bucket  ▼  │  📁 thumbnails  —       Mar 1     │                    │
│  │  ├ images  ▼  │  📁 originals   —       Feb 28    │  [Selected file    │
│  │  │  ├ 2024 ▼  │  🖼 hero.jpg    2.4 MB  Mar 3     │   preview here]    │
│  │  │  └ 2023    │  🖼 banner.png  840 KB  Mar 2     │                    │
│  │  └ videos     │  📄 meta.json   1.2 KB  Mar 1     │  hero.jpg          │
│  └ archive-bkt   │                                   │  2.4 MB · STANDARD │
│                  │                                   │  Last mod: Mar 3   │
│  PROFILES        │                                   │  ETag: a3f9...     │
│  + Add profile   │                                   │  [Presigned URL]   │
├──────────────────┴──────────────────────────────────┴────────────────────┤
│  ↑ hero.jpg  2.4 MB  ████████████████░░░░  78%  1.2 MB/s  ETA: 2s       │  ← Status
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 6. Keyboard Shortcuts

| Action | macOS | Windows |
|---|---|---|
| Upload file | ⌘U | Ctrl+U |
| Download selected | ⌘D | Ctrl+D |
| New folder | ⌘⇧N | Ctrl+Shift+N |
| Delete selected | ⌫ | Delete |
| Rename | ↩ | F2 |
| Select all | ⌘A | Ctrl+A |
| Copy presigned URL | ⌘⇧C | Ctrl+Shift+C |
| Toggle preview pane | ⌘P | Ctrl+P |
| Search | ⌘F | Ctrl+F |
| Refresh | ⌘R | F5 |
| Back | ⌘[ | Alt+← |
| Forward | ⌘] | Alt+→ |
| Go up | ⌘↑ | Alt+↑ |

---

## 7. Development Phases

### Phase 1 — Foundation (Week 1–2)
- [ ] Initialize Tauri 2 + React + TypeScript + Vite project
- [ ] Configure Tailwind CSS + shadcn/ui component library
- [ ] Implement credential entry UI + secure keyring storage (Rust)
- [ ] Implement S3 client initialization in Rust with aws-sdk-s3
- [ ] Bucket listing: Tauri command + React sidebar rendering
- [ ] Basic object listing for a selected bucket + prefix
- [ ] Breadcrumb navigation component

### Phase 2 — Core File Operations (Week 3–4)
- [ ] Upload: single file, folder, drag-and-drop from OS
- [ ] Download: single file and multi-select
- [ ] Delete with confirmation dialog
- [ ] Create folder (prefix object)
- [ ] Rename (S3 copy + delete pattern)
- [ ] Progress events via Tauri `emit` → React listener
- [ ] Transfer queue panel with per-file progress bars

### Phase 3 — Advanced Features (Week 5–6)
- [ ] Multi-select with Shift/Ctrl + click
- [ ] Right-click context menu
- [ ] Drag-and-drop move/copy within the app
- [ ] Drag-and-drop download to OS desktop
- [ ] File preview pane (images, text, PDF, video)
- [ ] Global search across bucket
- [ ] Filter by type, size, date

### Phase 4 — Power Features (Week 7–8)
- [ ] Presigned URL generation + copy + QR code
- [ ] Object versioning: list, download, restore, delete version
- [ ] Object metadata + tag editor
- [ ] Storage class viewer and changer
- [ ] Multipart upload for large files
- [ ] Pause / resume / cancel transfers
- [ ] Multiple credential profiles management

### Phase 5 — Polish & Release (Week 9–10)
- [ ] Light / Dark / System theme
- [ ] Settings panel (all preferences)
- [ ] Keyboard shortcuts throughout
- [ ] Error handling: expired credentials, permission errors, network loss
- [ ] macOS `.dmg` installer + Windows `.msi` / `.exe` installer via Tauri bundler
- [ ] Auto-updater via Tauri updater plugin
- [ ] README + user documentation

---

## 8. Key Rust Dependencies (Cargo.toml)

```toml
[dependencies]
tauri = { version = "2", features = ["tray-icon", "macos-proxy"] }
tauri-plugin-keyring = "2"
tauri-plugin-dialog = "2"
tauri-plugin-fs = "2"
tauri-plugin-shell = "2"
aws-sdk-s3 = "1"
aws-config = "1"
aws-credential-types = "1"
tokio = { version = "1", features = ["full"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
uuid = { version = "1", features = ["v4"] }
zip = "2"
```

---

## 9. Key Frontend Dependencies (package.json)

```json
{
  "dependencies": {
    "@tauri-apps/api": "^2",
    "@tauri-apps/plugin-dialog": "^2",
    "@tauri-apps/plugin-fs": "^2",
    "react": "^18",
    "react-dom": "^18",
    "zustand": "^5",
    "lucide-react": "latest",
    "@radix-ui/react-context-menu": "latest",
    "@radix-ui/react-dialog": "latest",
    "@radix-ui/react-progress": "latest",
    "@radix-ui/react-tooltip": "latest",
    "react-dropzone": "latest",
    "react-virtual": "latest",
    "date-fns": "latest",
    "bytes": "latest",
    "qrcode.react": "latest"
  }
}
```

---

## 10. Security Considerations

- **No plaintext secrets:** All credentials stored via OS keychain (macOS Keychain / Windows Credential Manager) using Tauri's keyring plugin. Never written to disk or localStorage.
- **Least privilege guidance:** Recommend users create a dedicated IAM user with only S3 permissions needed (not full admin).
- **No telemetry:** The app sends zero data to any external server. All S3 calls go directly from the user's machine to AWS.
- **HTTPS only:** All AWS SDK calls are over TLS. No option to downgrade.
- **Confirmation gates:** Destructive actions (delete bucket, delete object, permanent version delete) always require explicit confirmation dialogs.
- **IAM Policy template** provided in documentation for recommended minimum permissions.

---

## 11. Recommended IAM Policy (for users)

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:ListAllMyBuckets",
        "s3:GetBucketLocation",
        "s3:CreateBucket",
        "s3:DeleteBucket",
        "s3:ListBucket",
        "s3:ListBucketVersions",
        "s3:GetBucketVersioning",
        "s3:PutBucketVersioning",
        "s3:GetObject",
        "s3:PutObject",
        "s3:DeleteObject",
        "s3:DeleteObjectVersion",
        "s3:GetObjectTagging",
        "s3:PutObjectTagging",
        "s3:GetObjectAcl",
        "s3:PutObjectAcl"
      ],
      "Resource": "*"
    }
  ]
}
```

---

## 12. Deliverables

| Deliverable | Format |
|---|---|
| macOS installer | `.dmg` (universal binary — ARM + Intel) |
| Windows installer | `.msi` + `.exe` (NSIS) |
| Source code | GitHub repository |
| User documentation | In-app help + README.md |
| IAM policy template | JSON file bundled with installer |

---

*Plan version 1.0 — March 2026*
