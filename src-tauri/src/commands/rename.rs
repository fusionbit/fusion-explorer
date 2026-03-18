use tauri::State;
use super::client::S3ClientState;

#[tauri::command]
pub async fn rename_object(
    state: State<'_, S3ClientState>,
    bucket: String,
    old_key: String,
    new_key: String,
) -> Result<(), String> {
    let client = {
        let state_guard = state.client.lock().map_err(|e| e.to_string())?;
        match &*state_guard {
            Some(c) => c.clone(),
            None => return Err("Storage client not initialized.".to_string()),
        }
    };

    // Copy the object
    client.copy_object(&bucket, &old_key, &new_key).await?;

    // Delete the original object
    client.delete_objects(&bucket, vec![old_key]).await?;

    Ok(())
}
