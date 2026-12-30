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
    Gcp { service_account_json: String },
    #[serde(rename = "s3_compatible")]
    S3Compatible {
        service: String,
        access_key_id: String,
        secret_access_key: String,
        region: Option<String>,
        bucket_name: Option<String>,
        endpoint_url: String,
        path_style: bool,
        session_token: Option<String>,
    },
    #[serde(rename = "azure")]
    Azure {
        account_name: String,
        account_key: String,
        bucket_name: Option<String>,
    },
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

    entry
        .set_password(&json)
        .map_err(|e| format!("Failed to save credentials to keyring: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn load_credentials(profile: String) -> Result<CloudCredentials, String> {
    let entry = Entry::new("aws-s3-explorer", &profile)
        .map_err(|e| format!("Failed to access keyring: {}", e))?;

    let json = entry
        .get_password()
        .map_err(|e| format!("Failed to get credentials from keyring: {}", e))?;

    deserialize_credentials(&json)
}

fn deserialize_credentials(json: &str) -> Result<CloudCredentials, String> {
    let value: serde_json::Value =
        serde_json::from_str(json).map_err(|_| "Invalid stored credentials.".to_string())?;
    if value.get("provider").is_some() {
        return serde_json::from_value(value)
            .map_err(|_| "Invalid stored credentials for this provider.".into());
    }

    // Backwards compatibility for AWS profiles saved before provider tags existed.
    #[derive(Deserialize)]
    struct OldAwsCredentials {
        access_key_id: String,
        secret_access_key: String,
        region: Option<String>,
        endpoint_url: Option<String>,
    }
    let old: OldAwsCredentials =
        serde_json::from_value(value).map_err(|_| "Invalid legacy AWS credentials.".to_string())?;
    Ok(CloudCredentials::Aws {
        access_key_id: old.access_key_id,
        secret_access_key: old.secret_access_key,
        region: old.region,
        bucket_name: None,
        endpoint_url: old.endpoint_url,
    })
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
    entry
        .delete_credential()
        .map_err(|e| format!("Failed to delete credentials from keyring: {}", e))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stored_profiles_preserve_provider_and_legacy_format() {
        let legacy = r#"{"access_key_id":"fixture-id","secret_access_key":"fixture-secret","region":"us-east-1"}"#;
        assert!(matches!(
            deserialize_credentials(legacy).unwrap(),
            CloudCredentials::Aws {
                bucket_name: None,
                ..
            }
        ));
        let compatible = r#"{"provider":"s3_compatible","service":"minio","access_key_id":"fixture-id","secret_access_key":"fixture-secret","region":"us-east-1","endpoint_url":"http://localhost:9000","path_style":true}"#;
        let config = deserialize_credentials(compatible).unwrap();
        let json = serde_json::to_string(&config).unwrap();
        assert!(
            matches!(deserialize_credentials(&json).unwrap(), CloudCredentials::S3Compatible { service, path_style: true, .. } if service == "minio")
        );
        let malformed = r#"{"provider":"s3_compatible","access_key_id":"fixture-id","secret_access_key":"fixture-secret"}"#;
        assert!(deserialize_credentials(malformed).is_err());
        let azure = r#"{"provider":"azure","account_name":"fixtureaccount","account_key":"fixture-key","bucket_name":"container"}"#;
        assert!(
            matches!(deserialize_credentials(azure).unwrap(), CloudCredentials::Azure { bucket_name: Some(name), .. } if name == "container")
        );
    }
}
