use serde::{Deserialize, Serialize};
use tauri::State;

use super::client::S3ClientState;
use crate::storage::BucketInfo;

#[tauri::command]
pub async fn list_buckets(
    state: State<'_, S3ClientState>,
) -> Result<Vec<BucketInfo>, String> {
    let client = {
        let state_guard = state.client.lock().map_err(|e| e.to_string())?;
        match &*state_guard {
            Some(c) => c.clone(),
            None => return Err("Storage client not initialized. Please log in first.".to_string()),
        }
    };
    
    client.list_buckets().await
}
