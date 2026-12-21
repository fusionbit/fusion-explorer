use keyring::Entry;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(tag = "provider")]
pub enum CloudCredentials {
    #[serde(rename = "aws")]
    Aws {
        access_key_id: String,
        secret_access_key: String,
        region: Option<String>,
        bucket_name: Option<String>,
        endpoint_url: Option<String>,
    },
    #[serde(rename = "gcp")]
    Gcp {
        service_account_json: String,
    }
}

#[tauri::command]
pub async fn save_credentials(
    profile: String,
    credentials: CloudCredentials,
) -> Result<(), String> {
    let entry = Entry::new("aws-s3-explorer", &profile)
        .map_err(|e| format!("Failed to access keyring: {}", e))?;

    let json = serde_json::to_string(&credentials)
        .map_err(|e| format!("Failed to serialize credentials: {}", e))?;

    entry.set_password(&json)
        .map_err(|e| format!("Failed to save credentials to keyring: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn load_credentials(profile: String) -> Result<CloudCredentials, String> {
    let entry = Entry::new("aws-s3-explorer", &profile)
        .map_err(|e| format!("Failed to access keyring: {}", e))?;

    let json = entry.get_password()
        .map_err(|e| format!("Failed to get credentials from keyring: {}", e))?;

    // Backwards compatibility for old AwsCredentials format without 'provider' tag
    let credentials = serde_json::from_str::<CloudCredentials>(&json).or_else(|_| {
        #[derive(Deserialize)]
        struct OldAwsCredentials {
            access_key_id: String,
            secret_access_key: String,
            region: Option<String>,
            endpoint_url: Option<String>,
        }
        let old: OldAwsCredentials = serde_json::from_str(&json).map_err(|e| format!("Failed to deserialize credentials: {}", e))?;
        Ok::<CloudCredentials, String>(CloudCredentials::Aws {
            access_key_id: old.access_key_id,
            secret_access_key: old.secret_access_key,
            region: old.region,
            bucket_name: None,
            endpoint_url: old.endpoint_url,
        })
    })?;

    Ok(credentials)
}

#[tauri::command]
pub async fn delete_credentials(
    profile: String,
    app: tauri::AppHandle,
    thumbnails: tauri::State<'_, super::thumbnails::Thumbnails>,
) -> Result<(), String> {
    let entry = Entry::new("aws-s3-explorer", &profile)
        .map_err(|e| format!("Failed to access keyring: {}", e))?;

    // A cache I/O error must never block removal of stored credentials.
    if super::thumbnails::remove_profile(&app, &thumbnails, &profile).is_err() {
        eprintln!("Unable to remove cached thumbnails for the deleted profile");
    }
    entry.delete_credential()
        .map_err(|e| format!("Failed to delete credentials from keyring: {}", e))?;

    Ok(())
}
