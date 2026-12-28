use super::{auth::load_credentials, client::client_for_credentials};
use crate::storage::BucketInfo;
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
};
use sysinfo::Disks;
use tauri::ipc::Channel;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalDrive {
    path: String,
    name: String,
    external: bool,
    total: u64,
    available: u64,
}

fn drives() -> Vec<LocalDrive> {
    let mut result: Vec<_> = Disks::new_with_refreshed_list()
        .iter()
        .filter_map(|disk| {
            let mount = disk.mount_point();
            let path = mount.to_str()?.to_owned();
            if cfg!(target_os = "macos") && path.starts_with("/System/Volumes/") {
                return None;
            }
            let name = disk.name().to_string_lossy().into_owned();
            Some(LocalDrive {
                external: mount != Path::new("/")
                    && (disk.is_removable()
                        || (cfg!(target_os = "linux")
                            && (mount.starts_with("/media") || mount.starts_with("/run/media")))),
                name: if name.is_empty() { path.clone() } else { name },
                path,
                total: disk.total_space(),
                available: disk.available_space(),
            })
        })
        .collect();
    #[cfg(unix)]
    if !result.iter().any(|disk| disk.path == "/") {
        result.push(LocalDrive {
            path: "/".into(),
            name: "System drive".into(),
            external: false,
            total: 0,
            available: 0,
        });
    }
    result.sort_by(|a, b| a.external.cmp(&b.external).then(a.name.cmp(&b.name)));
    result.dedup_by(|a, b| a.path == b.path);
    result
}

#[tauri::command]
pub async fn list_local_drives() -> Result<Vec<LocalDrive>, String> {
    tauri::async_runtime::spawn_blocking(drives)
        .await
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalEntry {
    path: String,
    name: String,
    directory: bool,
    supported: bool,
    size: u64,
}

fn checked_path(root: &Path, path: &Path) -> Result<PathBuf, String> {
    let canonical = path.canonicalize().map_err(|e| e.to_string())?;
    if !canonical.starts_with(root) || path != canonical {
        return Err("The path leaves the selected drive or follows a symbolic link.".into());
    }
    Ok(canonical)
}

#[tauri::command]
pub async fn list_local_folder(root: String, path: String) -> Result<Vec<LocalEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(root)
            .canonicalize()
            .map_err(|e| e.to_string())?;
        // Windows canonical paths have a verbatim prefix; normalize the requested directory too.
        let path = PathBuf::from(path);
        let path = path.canonicalize().map_err(|e| e.to_string())?;
        if !path.starts_with(&root) {
            return Err("Folder is outside the selected drive.".into());
        }
        let mut entries = Vec::new();
        for child in fs::read_dir(path).map_err(|e| e.to_string())? {
            let child = child.map_err(|e| e.to_string())?;
            let meta = fs::symlink_metadata(child.path()).ok();
            let name = child.file_name();
            let directory = meta.as_ref().is_some_and(|meta| meta.is_dir());
            let supported = name.to_str().is_some()
                && meta
                    .as_ref()
                    .is_some_and(|meta| meta.is_dir() || meta.is_file());
            entries.push(LocalEntry {
                path: child.path().to_string_lossy().into_owned(),
                name: name.to_string_lossy().into_owned(),
                directory,
                supported,
                size: meta
                    .filter(|meta| meta.is_file())
                    .map_or(0, |meta| meta.len()),
            });
        }
        entries.sort_by(|a, b| {
            b.directory
                .cmp(&a.directory)
                .then(a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        Ok(entries)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_profile_buckets(profile: String) -> Result<Vec<BucketInfo>, String> {
    let credentials = load_credentials(profile).await?;
    client_for_credentials(&credentials)
        .await?
        .list_buckets()
        .await
}

#[derive(Clone, Serialize)]
pub struct LocalTransferProgress {
    completed: u64,
    failed: u64,
    bytes: u64,
    current: String,
}

#[derive(Serialize)]
pub struct LocalTransferResult {
    completed: u64,
    failed: u64,
    bytes: u64,
    errors: Vec<String>,
}

impl LocalTransferResult {
    fn record_error(&mut self, path: &Path, error: impl std::fmt::Display) {
        self.failed += 1;
        if self.errors.len() < 20 {
            self.errors.push(format!("{}: {}", path.display(), error));
        }
    }
}

fn same_entry(before: &fs::Metadata, after: &fs::Metadata) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        before.dev() == after.dev() && before.ino() == after.ino()
    }
    #[cfg(not(unix))]
    {
        before.created().is_ok() && before.created().ok() == after.created().ok()
    }
}

fn unchanged(before: &fs::Metadata, after: &fs::Metadata) -> bool {
    if !after.is_file()
        || !same_entry(before, after)
        || before.len() != after.len()
        || before.modified().is_err()
        || before.modified().ok() != after.modified().ok()
    {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        before.ctime() == after.ctime() && before.ctime_nsec() == after.ctime_nsec()
    }
    #[cfg(not(unix))]
    {
        true
    }
}

fn root_connected(root: &Path, original: &fs::Metadata) -> bool {
    fs::symlink_metadata(root).is_ok_and(|meta| meta.is_dir() && same_entry(original, &meta))
}

fn allowed_filesystem(root: &Path, original: &fs::Metadata, meta: &fs::Metadata) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if original.dev() == meta.dev() {
            return true;
        }
        // On macOS the system drive has a separate writable data volume exposed
        // through firmlinks such as /Users and /Applications.
        #[cfg(target_os = "macos")]
        if root == Path::new("/") {
            return fs::metadata("/System/Volumes/Data").is_ok_and(|data| data.dev() == meta.dev());
        }
        let _ = root;
        false
    }
    #[cfg(not(unix))]
    {
        let _ = (root, original, meta);
        true
    }
}

enum Work {
    Visit(PathBuf, String),
    FinishFolder(PathBuf, String, u64, fs::Metadata),
}

#[tauri::command]
pub async fn transfer_local_paths(
    profile: String,
    bucket: String,
    prefix: String,
    root: String,
    paths: Vec<String>,
    clone_drive: bool,
    move_files: bool,
    progress: Channel<LocalTransferProgress>,
) -> Result<LocalTransferResult, String> {
    let selected_root = PathBuf::from(&root);
    if !drives().iter().any(|drive| drive.path == root) {
        return Err("The selected drive is no longer connected.".into());
    }
    let root = selected_root.canonicalize().map_err(|e| e.to_string())?;
    let root_meta = fs::symlink_metadata(&root).map_err(|e| e.to_string())?;
    if clone_drive && move_files {
        return Err("A drive clone cannot remove source files.".into());
    }
    if prefix.is_empty() || !prefix.ends_with('/') {
        return Err("Choose a destination folder.".into());
    }
    let credentials = load_credentials(profile).await?;
    let client = client_for_credentials(&credentials).await?;
    // Separate mounts must be cloned independently.
    let mounts: Vec<_> = Disks::new_with_refreshed_list()
        .iter()
        .filter_map(|disk| disk.mount_point().canonicalize().ok())
        .filter(|mount| mount != &root && mount.starts_with(&root))
        .collect();
    let mut pending = Vec::new();
    if clone_drive {
        pending.push(Work::Visit(root.clone(), prefix.clone()));
    } else {
        if paths.is_empty() {
            return Err("Select files or folders to transfer.".into());
        }
        for path in paths {
            let path = PathBuf::from(path);
            let canonical = path.canonicalize().map_err(|e| e.to_string())?;
            if canonical == root
                || !canonical.starts_with(&root)
                || fs::symlink_metadata(&path)
                    .map_err(|e| e.to_string())?
                    .file_type()
                    .is_symlink()
            {
                return Err("Select regular files or folders inside the drive.".into());
            }
            if !path.starts_with(&selected_root) && !path.starts_with(&root) {
                return Err("The selected item is outside the drive.".into());
            }
            let name = canonical
                .file_name()
                .and_then(|n| n.to_str())
                .ok_or("Unsupported file name.")?;
            pending.push(Work::Visit(canonical.clone(), format!("{prefix}{name}")));
        }
    }
    let mut result = LocalTransferResult {
        completed: 0,
        failed: 0,
        bytes: 0,
        errors: Vec::new(),
    };

    while let Some(work) = pending.pop() {
        if !root_connected(&root, &root_meta) {
            result.record_error(&root, "Drive disconnected or changed during the transfer.");
            break;
        }
        let (path, key) = match work {
            Work::FinishFolder(path, key, failures_before, original) => {
                // The marker preserves empty folders, including an empty drive.
                match client
                    .put_object(
                        &bucket,
                        &format!("{}/", key.trim_end_matches('/')),
                        Vec::new(),
                    )
                    .await
                {
                    Ok(()) => {
                        if move_files && result.failed == failures_before {
                            let same_folder = fs::symlink_metadata(&path)
                                .is_ok_and(|meta| meta.is_dir() && same_entry(&original, &meta));
                            if !same_folder
                                || checked_path(&root, &path).is_err()
                                || !root_connected(&root, &root_meta)
                            {
                                result.record_error(
                                    &path,
                                    "Folder uploaded, but source changed; kept the local folder.",
                                );
                                continue;
                            }
                            if let Err(error) = tokio::fs::remove_dir(&path).await {
                                result.record_error(&path, format!("Folder uploaded, but could not remove local folder: {error}"));
                            }
                        }
                        result.completed += 1;
                    }
                    Err(error) => result.record_error(&path, error),
                }
                continue;
            }
            Work::Visit(path, key) => (path, key),
        };
        let _ = progress.send(LocalTransferProgress {
            completed: result.completed,
            failed: result.failed,
            bytes: result.bytes,
            current: path.to_string_lossy().into_owned(),
        });
        if mounts.iter().any(|mount| path.starts_with(mount)) {
            if !clone_drive {
                result.record_error(
                    &path,
                    "Select this mounted drive directly to transfer its files.",
                );
            }
            continue;
        }
        let meta = match checked_path(&root, &path)
            .and_then(|_| fs::symlink_metadata(&path).map_err(|e| e.to_string()))
        {
            Ok(meta) => meta,
            Err(error) => {
                result.record_error(&path, error);
                continue;
            }
        };
        if !allowed_filesystem(&root, &root_meta, &meta) {
            if !clone_drive {
                result.record_error(&path, "This item is on a separate filesystem.");
            }
            continue;
        }
        if cfg!(target_os = "macos")
            && root == Path::new("/")
            && path == Path::new("/System/Volumes")
        {
            continue;
        }
        if meta.is_dir() {
            match fs::read_dir(&path) {
                Ok(children) => {
                    pending.push(Work::FinishFolder(
                        path.clone(),
                        key.clone(),
                        result.failed,
                        meta,
                    ));
                    for child in children {
                        match child {
                            Ok(child) => match child.file_name().to_str() {
                                Some(name) => pending.push(Work::Visit(
                                    child.path(),
                                    format!("{}/{name}", key.trim_end_matches('/')),
                                )),
                                None => {
                                    result.record_error(&child.path(), "Unsupported file name.")
                                }
                            },
                            Err(error) => result.record_error(&path, error),
                        }
                    }
                }
                Err(error) => result.record_error(&path, error),
            }
        } else if meta.is_file() {
            let Some(source) = path.to_str() else {
                result.record_error(&path, "Unsupported file path.");
                continue;
            };
            match client.upload_file(&bucket, &key, source).await {
                Ok(()) => {
                    result.bytes += meta.len();
                    if move_files {
                        let current = fs::symlink_metadata(&path);
                        if !current.as_ref().is_ok_and(|after| unchanged(&meta, after))
                            || checked_path(&root, &path).is_err()
                            || !root_connected(&root, &root_meta)
                        {
                            result.record_error(
                                &path,
                                "Uploaded, but source changed; kept the local file.",
                            );
                            continue;
                        }
                        if let Err(error) = tokio::fs::remove_file(&path).await {
                            result.record_error(
                                &path,
                                format!("Uploaded, but could not remove local file: {error}"),
                            );
                            continue;
                        }
                    }
                    result.completed += 1;
                }
                Err(error) => result.record_error(&path, error),
            }
        } else {
            result.record_error(&path, "Symbolic links and special files are skipped.");
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_paths_outside_root_and_preserves_changed_files() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap().join("drive");
        fs::create_dir(&root).unwrap();
        let file = root.join("photo.jpg");
        fs::write(&file, b"photo").unwrap();
        let before = fs::symlink_metadata(&file).unwrap();

        assert_eq!(checked_path(&root, &file).unwrap(), file);
        assert!(unchanged(&before, &fs::symlink_metadata(&file).unwrap()));
        fs::write(&file, b"updated photo").unwrap();
        assert!(!unchanged(&before, &fs::symlink_metadata(&file).unwrap()));
        assert!(checked_path(&root, root.parent().unwrap()).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_and_detects_replaced_drive_root() {
        use std::os::unix::fs::symlink;
        let temp = tempfile::tempdir().unwrap();
        let parent = temp.path().canonicalize().unwrap();
        let root = parent.join("drive");
        let other = parent.join("other");
        fs::create_dir(&root).unwrap();
        fs::create_dir(&other).unwrap();
        let original = fs::symlink_metadata(&root).unwrap();
        symlink(&other, root.join("link")).unwrap();

        assert!(checked_path(&root, &root.join("link")).is_err());
        assert!(root_connected(&root, &original));
        fs::rename(&root, parent.join("old-drive")).unwrap();
        fs::rename(&other, &root).unwrap();
        assert!(!root_connected(&root, &original));
    }
}
