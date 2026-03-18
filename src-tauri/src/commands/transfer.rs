use tauri::{AppHandle, State};

use super::client::S3ClientState;

#[derive(Clone, serde::Serialize)]
pub struct ProgressEvent {
    pub file_name: String,
    pub loaded: u64,
    pub total: u64,
}

#[tauri::command]
pub async fn upload_file(
    app: AppHandle,
    state: State<'_, S3ClientState>,
    bucket: String,
    prefix: String,
    file_path: String,
) -> Result<(), String> {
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

    client.upload_file(&app, &bucket, &object_key, &file_path).await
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
