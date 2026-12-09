use tauri::State;
use serde::Serialize;
use futures::future::join_all;

use super::client::S3ClientState;

#[derive(Serialize)]
pub struct SearchResult {
    pub bucket: String,
    pub key: String,
    pub size: i64,
    pub last_modified: Option<i64>,
}

#[tauri::command]
pub async fn search_objects(
    state: State<'_, S3ClientState>,
    search_query: String,
) -> Result<Vec<SearchResult>, String> {
    let client = {
        let state_guard = state.client.lock().map_err(|e| e.to_string())?;
        match &*state_guard {
            Some(c) => c.clone(),
            None => return Err("Storage client not initialized.".to_string()),
        }
    };

    if search_query.trim().is_empty() {
        return Ok(vec![]);
    }

    let query = search_query.to_lowercase();

    // 1. List all buckets
    let buckets = client.list_buckets().await?;

    let mut tasks = vec![];

    // 2. Spawn a task for each bucket to list objects
    for bucket in buckets {
        let client_clone = client.clone();
        let query_clone = query.clone();
        let bucket_name_clone = bucket.name.clone();

        let task = tokio::spawn(async move {
            let mut results = vec![];
            
            // Note: For large buckets, this will only check the first 1000 items
            // In a production app with huge buckets, you'd need pagination and probably
            // a proper indexing service (like AWS Macie or ElasticSearch) 
            // rather than real-time ListObjects.
            if let Ok(objects) = client_clone.list_objects(&bucket_name_clone, "", false).await {
                for obj in objects {
                    if obj.key.to_lowercase().contains(&query_clone) {
                        let size = obj.size;
                        // Let's try to parse the timestamp or just use 0 if failing
                        let last_modified = obj.last_modified.parse::<i64>().ok();
                        
                        results.push(SearchResult {
                            bucket: bucket_name_clone.clone(),
                            key: obj.key,
                            size,
                            last_modified,
                        });
                    }
                }
            }
            results
        });
        tasks.push(task);
    }

    // 3. Wait for all tasks to complete
    let mut all_results = vec![];
    let task_results = join_all(tasks).await;

    for res in task_results {
        if let Ok(mut bucket_results) = res {
            all_results.append(&mut bucket_results);
        }
    }

    Ok(all_results)
}
