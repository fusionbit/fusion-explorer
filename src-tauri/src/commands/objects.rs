use tauri::State;
use crate::storage::ObjectInfo;
use super::client::S3ClientState;

#[tauri::command]
pub async fn list_objects(
    bucket: String,
    prefix: String,
    state: State<'_, S3ClientState>,
) -> Result<Vec<ObjectInfo>, String> {
    let client = {
        let state_guard = state.client.lock().map_err(|e| e.to_string())?;
        match &*state_guard {
            Some(c) => c.clone(),
            None => return Err("Storage client not initialized.".to_string()),
        }
    };

    client.list_objects(&bucket, &prefix).await
}
