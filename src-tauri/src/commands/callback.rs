use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use reqwest::Client;
use keyring::Entry;
use tauri::Emitter;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum S3ObjectProperty {
    Key,
    Bucket,
    FileName,
    FileExtension,
    ParentFolder,
    S3Uri,
    Arn,
    ObjectUrl,
    Size,
    ETag,
    ContentType,
}

impl S3ObjectProperty {
    pub fn get_value(&self, bucket: &str, key: &str, size: u64, etag: &str, content_type: &str, region: &str, prefix: &str) -> String {
        match self {
            S3ObjectProperty::Key => key.to_string(),
            S3ObjectProperty::Bucket => bucket.to_string(),
            S3ObjectProperty::FileName => key.split('/').last().unwrap_or(key).to_string(),
            S3ObjectProperty::FileExtension => {
                key.split('.').last()
                    .filter(|_| key.contains('.'))
                    .unwrap_or("")
                    .to_string()
            }
            S3ObjectProperty::ParentFolder => {
                if prefix.is_empty() {
                    "root".to_string()
                } else {
                    // Remove trailing slash if present
                    prefix.trim_end_matches('/').to_string()
                }
            }
            S3ObjectProperty::S3Uri => format!("s3://{}/{}", bucket, key),
            S3ObjectProperty::Arn => format!("arn:aws:s3:::{}/{}", bucket, key),
            S3ObjectProperty::ObjectUrl => {
                format!("https://{}.s3.{}.amazonaws.com/{}", bucket, region, key)
            }
            S3ObjectProperty::Size => size.to_string(),
            S3ObjectProperty::ETag => etag.to_string(),
            S3ObjectProperty::ContentType => content_type.to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParameterMapping {
    pub parameter_name: String,
    pub source: S3ObjectProperty,
    pub custom_value: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum HttpMethod {
    Get,
    Post,
    Put,
    Patch,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CallbackConfig {
    pub enabled: bool,
    pub url: String,
    pub method: HttpMethod,
    pub headers: HashMap<String, String>,
    pub parameter_mappings: Vec<ParameterMapping>,
    pub timeout_seconds: u64,
    pub retry_count: u32,
}

impl Default for CallbackConfig {
    fn default() -> Self {
        let mut default_headers = HashMap::new();
        default_headers.insert("Content-Type".to_string(), "application/json".to_string());
        
        Self {
            enabled: false,
            url: String::new(),
            method: HttpMethod::Post,
            headers: default_headers,
            parameter_mappings: Vec::new(),
            timeout_seconds: 30,
            retry_count: 3,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct S3ObjectInfo {
    pub bucket: String,
    pub key: String,
    pub prefix: String,
    pub size: u64,
    pub etag: String,
    pub content_type: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CallbackResult {
    pub success: bool,
    pub status_code: Option<u16>,
    pub error_message: Option<String>,
}

const CALLBACK_CONFIG_KEY: &str = "callback_config";

#[tauri::command]
pub async fn save_callback_config(config: CallbackConfig) -> Result<(), String> {
    let entry = Entry::new("aws-s3-explorer", CALLBACK_CONFIG_KEY)
        .map_err(|e| format!("Failed to access keyring: {}", e))?;

    let json = serde_json::to_string(&config)
        .map_err(|e| format!("Failed to serialize config: {}", e))?;

    entry.set_password(&json)
        .map_err(|e| format!("Failed to save config to keyring: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn load_callback_config() -> Result<CallbackConfig, String> {
    let entry = Entry::new("aws-s3-explorer", CALLBACK_CONFIG_KEY)
        .map_err(|e| format!("Failed to access keyring: {}", e))?;

    let json = entry.get_password()
        .map_err(|_| {
            serde_json::to_string(&CallbackConfig::default()).unwrap()
        })?;

    let config = serde_json::from_str(&json)
        .map_err(|e| format!("Failed to deserialize config: {}", e))?;

    Ok(config)
}

#[tauri::command]
pub async fn delete_callback_config() -> Result<(), String> {
    let entry = Entry::new("aws-s3-explorer", CALLBACK_CONFIG_KEY)
        .map_err(|e| format!("Failed to access keyring: {}", e))?;

    entry.delete_credential()
        .map_err(|e| format!("Failed to delete config from keyring: {}", e))?;

    Ok(())
}

#[derive(Clone, serde::Serialize)]
pub struct CallbackEvent {
    pub file_name: String,
    pub success: bool,
    pub status_code: Option<u16>,
    pub error_message: Option<String>,
}

pub async fn execute_upload_callback(
    app: &tauri::AppHandle,
    config: &CallbackConfig,
    object_info: &S3ObjectInfo,
    region: &str,
) -> CallbackResult {
    if !config.enabled || config.url.is_empty() {
        return CallbackResult {
            success: true,
            status_code: None,
            error_message: None,
        };
    }

    let mut params: HashMap<String, String> = HashMap::new();
    for mapping in &config.parameter_mappings {
        let value = if let Some(ref custom) = mapping.custom_value {
            if custom.is_empty() {
                mapping.source.get_value(
                    &object_info.bucket,
                    &object_info.key,
                    object_info.size,
                    &object_info.etag,
                    &object_info.content_type,
                    region,
                    &object_info.prefix,
                )
            } else {
                custom.clone()
            }
        } else {
            mapping.source.get_value(
                &object_info.bucket,
                &object_info.key,
                object_info.size,
                &object_info.etag,
                &object_info.content_type,
                region,
                &object_info.prefix,
            )
        };
        params.insert(mapping.parameter_name.clone(), value);
    }

    if !params.contains_key("status") {
        params.insert("status".to_string(), "uploaded".to_string());
    }

    let client = Client::builder()
        .timeout(std::time::Duration::from_secs(config.timeout_seconds))
        .build();

    let client = match client {
        Ok(c) => c,
        Err(e) => return CallbackResult {
            success: false,
            status_code: None,
            error_message: Some(format!("Failed to create HTTP client: {}", e)),
        },
    };

    let url = if matches!(config.method, HttpMethod::Get) && !params.is_empty() {
        let query_string = params.iter()
            .map(|(k, v)| format!("{}={}", urlencoding::encode(k), urlencoding::encode(v)))
            .collect::<Vec<_>>()
            .join("&");
        format!("{}?{}", config.url, query_string)
    } else {
        config.url.clone()
    };

    let mut request = match config.method {
        HttpMethod::Get => client.get(&url),
        HttpMethod::Post => client.post(&url).json(&params),
        HttpMethod::Put => client.put(&url).json(&params),
        HttpMethod::Patch => client.patch(&url).json(&params),
    };

    for (key, value) in &config.headers {
        request = request.header(key, value);
    }

    let response: Result<reqwest::Response, reqwest::Error> = request.send().await;

    let result = match response {
        Ok(resp) => {
            let status = resp.status();
            if status.is_success() {
                CallbackResult {
                    success: true,
                    status_code: Some(status.as_u16()),
                    error_message: None,
                }
            } else {
                let body: String = resp.text().await.unwrap_or_default();
                // Log full error response for debugging
                eprintln!(
                    "[CALLBACK ERROR] File: {} | HTTP: {} | Response:\n{}",
                    object_info.key,
                    status,
                    body
                );
                // Clean up error message - don't show full HTML
                let error_msg = if body.len() > 200 {
                    // If response is large (like Django debug page), just show status
                    format!("Server returned HTTP {} Internal Server Error", status)
                } else {
                    format!("HTTP {}: {}", status, body)
                };
                CallbackResult {
                    success: false,
                    status_code: Some(status.as_u16()),
                    error_message: Some(error_msg),
                }
            }
        }
        Err(e) => {
            eprintln!("[CALLBACK ERROR] Request failed for {}: {}", object_info.key, e);
            CallbackResult {
                success: false,
                status_code: None,
                error_message: Some(format!("Request failed: {}", e)),
            }
        },
    };

    // Emit event for frontend notification
    let file_name = object_info.key.split('/').last().unwrap_or(&object_info.key).to_string();
    let _ = app.emit("callback-complete", CallbackEvent {
        file_name,
        success: result.success,
        status_code: result.status_code,
        error_message: result.error_message.clone(),
    });

    result
}
