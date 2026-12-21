use std::io::Write;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, State};
use zip::write::SimpleFileOptions;

use super::client::S3ClientState;
use crate::commands::callback::{
    execute_upload_callback, load_callback_config, S3ObjectInfo, CallbackResult
};

pub struct DownloadCancelFlag {
    pub cancelled: Arc<AtomicBool>,
}

impl DownloadCancelFlag {
    pub fn new() -> Self {
        Self {
            cancelled: Arc::new(AtomicBool::new(false)),
        }
    }
}

#[tauri::command]
pub fn cancel_download(flag: State<'_, DownloadCancelFlag>) {
    flag.cancelled.store(true, Ordering::SeqCst);
}

#[derive(Clone, serde::Serialize)]
pub struct ProgressEvent {
    pub file_name: String,
    pub loaded: u64,
    pub total: u64,
}

#[derive(serde::Serialize)]
pub struct UploadProgress {
    total: u64,
    complete: bool,
}

#[tauri::command]
pub async fn upload_file(
    app: AppHandle,
    state: State<'_, S3ClientState>,
    bucket: String,
    prefix: String,
    file_path: String,
    region: Option<String>,
    progress: Channel<UploadProgress>,
) -> Result<CallbackResult, String> {
    let client = {
        let state_guard = state.client.lock().map_err(|e| e.to_string())?;
        match &*state_guard {
            Some(c) => c.clone(),
            None => return Err("Storage client not initialized.".to_string()),
        }
    };

    let path = std::path::Path::new(&file_path);
    let file_name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let object_key = format!("{}{}", prefix, file_name);

    let metadata = std::fs::metadata(&file_path)
        .map_err(|e| format!("Failed to read file metadata: {}", e))?;
    if !metadata.is_file() {
        return Err("The upload source must be a regular file.".to_string());
    }
    let file_size = metadata.len();
    
    let content_type = mime_guess::from_path(&file_path)
        .first_or_octet_stream()
        .to_string();

    let _ = progress.send(UploadProgress {
        total: file_size,
        complete: false,
    });

    client.upload_file(&bucket, &object_key, &file_path).await?;

    let _ = progress.send(UploadProgress {
        total: file_size,
        complete: true,
    });
    drop(progress);

    let callback_config = load_callback_config().await.unwrap_or_default();

    let object_info = S3ObjectInfo {
        bucket: bucket.clone(),
        key: object_key.clone(),
        prefix: prefix.clone(),
        size: file_size,
        etag: String::new(),
        content_type,
    };

    let region_str = region.unwrap_or_else(|| "us-east-1".to_string());

    let result = execute_upload_callback(&app, &callback_config, &object_info, &region_str).await;

    Ok(result)
}

#[tauri::command]
pub async fn download_file(
    app: AppHandle,
    state: State<'_, S3ClientState>,
    bucket: String,
    key: String,
    download_path: String,
) -> Result<(), String> {
    let client = {
        let state_guard = state.client.lock().map_err(|e| e.to_string())?;
        match &*state_guard {
            Some(c) => c.clone(),
            None => return Err("Storage client not initialized.".to_string()),
        }
    };

    client.download_file(&app, &bucket, &key, &download_path).await
}

#[tauri::command]
pub async fn create_folder(
    state: State<'_, S3ClientState>,
    bucket: String,
    prefix: String,
    folder_name: String,
) -> Result<(), String> {
    let client = {
        let state_guard = state.client.lock().map_err(|e| e.to_string())?;
        match &*state_guard {
            Some(c) => c.clone(),
            None => return Err("Storage client not initialized.".to_string()),
        }
    };

    let object_key = format!("{}{}/", prefix, folder_name);

    // Folders are 0 byte objects ending with a slash
    client.put_object(&bucket, &object_key, Vec::new()).await
}

#[tauri::command]
pub async fn delete_objects(
    state: State<'_, S3ClientState>,
    bucket: String,
    keys: Vec<String>,
) -> Result<(), String> {
    let client = {
        let state_guard = state.client.lock().map_err(|e| e.to_string())?;
        match &*state_guard {
            Some(c) => c.clone(),
            None => return Err("Storage client not initialized.".to_string()),
        }
    };

    client.delete_objects(&bucket, keys).await
}

#[tauri::command]
pub async fn download_files_as_zip(
    app: AppHandle,
    state: State<'_, S3ClientState>,
    cancel_flag: State<'_, DownloadCancelFlag>,
    bucket: String,
    keys: Vec<String>,
    zip_path: String,
    base_prefix: String,
) -> Result<(), String> {
    let client = {
        let state_guard = state.client.lock().map_err(|e| e.to_string())?;
        match &*state_guard {
            Some(c) => c.clone(),
            None => return Err("Storage client not initialized.".to_string()),
        }
    };

    // Reset cancellation flag for this new download
    cancel_flag.cancelled.store(false, Ordering::SeqCst);
    let cancelled = Arc::clone(&cancel_flag.cancelled);

    // Expand any folder keys into their recursive file contents.
    // Each entry is (full_s3_key, zip_entry_path).
    // zip_entry_path strips base_prefix so paths are relative inside the archive.
    let mut file_entries: Vec<(String, String)> = Vec::new();

    for key in &keys {
        if cancelled.load(Ordering::SeqCst) {
            return Err("cancelled".to_string());
        }
        if key.ends_with('/') {
            let sub_keys = client.list_objects_recursive(&bucket, key).await?;
            for sub_key in sub_keys {
                let entry_name = sub_key
                    .strip_prefix(&base_prefix)
                    .unwrap_or(&sub_key)
                    .to_string();
                file_entries.push((sub_key, entry_name));
            }
        } else {
            let entry_name = key
                .strip_prefix(&base_prefix)
                .unwrap_or_else(|| key.split('/').last().unwrap_or(key))
                .to_string();
            file_entries.push((key.clone(), entry_name));
        }
    }

    if file_entries.is_empty() {
        return Err("No files found to download.".to_string());
    }

    let zip_file = std::fs::File::create(&zip_path)
        .map_err(|e| format!("Failed to create zip file: {}", e))?;
    let mut zip_writer = zip::ZipWriter::new(zip_file);
    let options = SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    let total = file_entries.len() as u64;

    for (i, (s3_key, entry_name)) in file_entries.iter().enumerate() {
        if cancelled.load(Ordering::SeqCst) {
            drop(zip_writer);
            let _ = std::fs::remove_file(&zip_path);
            return Err("cancelled".to_string());
        }

        let _ = app.emit("download-progress", ProgressEvent {
            file_name: entry_name.clone(),
            loaded: i as u64,
            total,
        });

        let bytes = client.get_object_bytes(&bucket, s3_key, None).await?;

        zip_writer
            .start_file(entry_name, options)
            .map_err(|e| format!("Failed to start zip entry '{}': {}", entry_name, e))?;
        zip_writer
            .write_all(&bytes)
            .map_err(|e| format!("Failed to write zip entry '{}': {}", entry_name, e))?;
    }

    zip_writer
        .finish()
        .map_err(|e| format!("Failed to finalize zip: {}", e))?;

    let _ = app.emit("download-progress", ProgressEvent {
        file_name: "archive.zip".to_string(),
        loaded: total,
        total,
    });

    Ok(())
}
