use tauri::State;
use super::client::S3ClientState;

#[tauri::command]
pub async fn generate_presigned_url(
    state: State<'_, S3ClientState>,
    bucket: String,
    key: String,
    expires_in_secs: u32,
) -> Result<String, String> {
    let client = {
        let state_guard = state.client.lock().map_err(|e| e.to_string())?;
        match &*state_guard {
            Some(c) => c.clone(),
            None => return Err("Storage client not initialized.".to_string()),
        }
    };

    client.generate_presigned_url(&bucket, &key, expires_in_secs).await
}
