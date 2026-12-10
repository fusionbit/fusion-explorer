use serde::Serialize;
use std::{fs, path::PathBuf};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadEntry {
    relative_path: String,
    #[serde(flatten)]
    source: UploadSource,
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum UploadSource {
    File { file_path: String },
    EmptyFolder,
    Failed { error: String },
}

impl UploadSource {
    fn failed(error: impl Into<String>) -> Self {
        Self::Failed {
            error: error.into(),
        }
    }
}

#[tauri::command]
pub async fn prepare_uploads(paths: Vec<PathBuf>) -> Result<Vec<UploadEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || collect_upload_entries(paths))
        .await
        .map_err(|error| format!("Could not prepare uploads: {error}"))
}

fn collect_upload_entries(paths: Vec<PathBuf>) -> Vec<UploadEntry> {
    let mut uploads = Vec::new();

    for root in paths {
        let Some(name) = root.file_name().and_then(|name| name.to_str()) else {
            uploads.push(UploadEntry {
                relative_path: root.display().to_string(),
                source: UploadSource::failed(
                    "The selected path has no usable file or folder name.",
                ),
            });
            continue;
        };

        // Resolve links selected directly, and use each child's own type inside a directory.
        let root_type = fs::metadata(&root).map(|metadata| metadata.file_type());
        let name = name.to_owned();
        let mut pending = vec![(root, name, root_type)];

        while let Some((path, relative_path, file_type)) = pending.pop() {
            let source = match file_type {
                Ok(kind) if kind.is_file() => match path.into_os_string().into_string() {
                    Ok(file_path) => UploadSource::File { file_path },
                    Err(_) => {
                        UploadSource::failed("The file path contains unsupported characters.")
                    }
                },
                Ok(kind) if kind.is_dir() => match fs::read_dir(&path) {
                    Ok(children) => {
                        let mut children = children.peekable();
                        if children.peek().is_none() {
                            uploads.push(UploadEntry {
                                relative_path,
                                source: UploadSource::EmptyFolder,
                            });
                            continue;
                        }

                        for child in children {
                            match child {
                                Ok(child) => {
                                    let child_name = child.file_name();
                                    if let Some(child_name) = child_name.to_str() {
                                        pending.push((
                                            child.path(),
                                            format!("{relative_path}/{child_name}"),
                                            child.file_type(),
                                        ));
                                    } else {
                                        uploads.push(UploadEntry {
                                            relative_path: format!(
                                                "{relative_path}/{}",
                                                child_name.to_string_lossy()
                                            ),
                                            source: UploadSource::failed(
                                                "The name contains unsupported characters.",
                                            ),
                                        });
                                    }
                                }
                                Err(error) => uploads.push(UploadEntry {
                                    relative_path: relative_path.clone(),
                                    source: UploadSource::failed(format!(
                                        "Could not read a folder item: {error}"
                                    )),
                                }),
                            }
                        }
                        continue;
                    }
                    Err(error) => UploadSource::failed(format!("Could not read folder: {error}")),
                },
                Ok(kind) if kind.is_symlink() => {
                    UploadSource::failed("Symbolic links inside folders are skipped.")
                }
                Ok(_) => UploadSource::failed("This item is neither a regular file nor a folder."),
                Err(error) => UploadSource::failed(format!("Could not inspect item: {error}")),
            };

            uploads.push(UploadEntry {
                relative_path,
                source,
            });
        }
    }

    uploads
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn prepares_mixed_drops_with_nested_files_empty_folders_and_failures() {
        let temp = std::env::temp_dir().join(format!("fusion-upload-{}", uuid::Uuid::new_v4()));
        let folder = temp.join("Photos");
        let nested = folder.join("December");
        let photo = nested.join("trip 1.jpg");
        let loose = temp.join("readme.txt");
        let missing = temp.join("missing.txt");

        fs::create_dir_all(nested.join("Empty")).unwrap();
        fs::write(&photo, b"photo").unwrap();
        fs::write(&loose, b"readme").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&temp, folder.join("link")).unwrap();

        let entries = collect_upload_entries(vec![folder, missing, loose.clone()]);
        fs::remove_dir_all(temp).unwrap();

        let entries: std::collections::HashMap<_, _> = entries
            .iter()
            .map(|entry| {
                (
                    entry.relative_path.as_str(),
                    serde_json::to_value(entry).unwrap(),
                )
            })
            .collect();

        assert_eq!(
            entries["Photos/December/trip 1.jpg"],
            json!({ "relativePath": "Photos/December/trip 1.jpg", "kind": "file", "filePath": photo })
        );
        assert_eq!(
            entries["Photos/December/Empty"],
            json!({ "relativePath": "Photos/December/Empty", "kind": "emptyFolder" })
        );
        assert_eq!(
            entries["readme.txt"],
            json!({ "relativePath": "readme.txt", "kind": "file", "filePath": loose })
        );
        assert_eq!(entries["missing.txt"]["kind"], "failed");
        #[cfg(unix)]
        assert_eq!(entries["Photos/link"]["kind"], "failed");
        assert!(!entries.contains_key("Photos"));
    }
}
