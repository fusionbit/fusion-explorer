use tauri::State;
use crate::storage::ObjectInfo;
use super::client::S3ClientState;

#[tauri::command]
pub async fn list_objects(
    bucket: String,
    prefix: String,
    folders_only: Option<bool>,
    state: State<'_, S3ClientState>,
) -> Result<Vec<ObjectInfo>, String> {
    let client = {
        let state_guard = state.client.lock().map_err(|e| e.to_string())?;
        match &*state_guard {
            Some(c) => c.clone(),
            None => return Err("Storage client not initialized.".to_string()),
        }
    };

    client.list_objects(&bucket, &prefix, folders_only.unwrap_or(false)).await
}

#[derive(serde::Serialize)]
pub struct MoveFailure {
    key: String,
    reason: String,
}

#[tauri::command]
pub async fn move_files(
    bucket: String,
    source_prefix: String,
    destination_prefix: String,
    files: Vec<String>,
    state: State<'_, S3ClientState>,
) -> Result<Vec<MoveFailure>, String> {
    if source_prefix == destination_prefix {
        return Err("Choose a different destination folder.".to_string());
    }
    if [&source_prefix, &destination_prefix]
        .iter()
        .any(|prefix| !prefix.is_empty() && !prefix.ends_with('/'))
        || files.is_empty()
        || files.iter().any(|name| name.is_empty() || name.contains('/'))
    {
        return Err("Choose files and a destination folder.".to_string());
    }

    let client = state
        .client
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Storage client not initialized.")?;

    let mut failures = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for key in files {
        if !seen.insert(key.clone()) {
            continue;
        }
        let source_key = format!("{source_prefix}{key}");
        let destination_key = format!("{destination_prefix}{key}");
        if let Err(reason) = client.move_file(&bucket, &source_key, &destination_key).await {
            failures.push(MoveFailure { key, reason });
        }
    }
    Ok(failures)
}

#[tauri::command]
pub async fn preview_bytes(
    bucket: String,
    key: String,
    state: State<'_, S3ClientState>,
) -> Result<tauri::ipc::Response, String> {
    // Bound the actual stream even if the object grew since it was listed.
    let client = state
        .client
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Storage client not initialized.")?;
    let bytes = client.get_object_bytes(&bucket, &key, Some(8 * 1024 * 1024)).await?;
    Ok(tauri::ipc::Response::new(bytes))
}
