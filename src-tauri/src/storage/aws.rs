use async_trait::async_trait;
use aws_sdk_s3::Client;
use std::fs::File;
use std::io::Read;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;
use std::time::Duration;

use super::{BucketInfo, ObjectInfo, StorageClient};
use crate::commands::transfer::ProgressEvent;

pub struct AwsStorage {
    client: Client,
}

impl AwsStorage {
    pub fn new(client: Client) -> Self {
        Self { client }
    }
}

#[async_trait]
impl StorageClient for AwsStorage {
    async fn list_buckets(&self) -> Result<Vec<BucketInfo>, String> {
        let resp = self.client
            .list_buckets()
            .send()
            .await
            .map_err(|e| format!("Failed to list buckets: {}", e))?;

        let buckets = resp.buckets();
        
        let result = buckets
            .iter()
            .map(|b| BucketInfo {
                name: b.name().unwrap_or_default().to_string(),
                creation_date: b.creation_date().map(|d| d.to_string()),
            })
            .collect();

        Ok(result)
    }

    async fn list_objects(&self, bucket: &str, prefix: &str) -> Result<Vec<ObjectInfo>, String> {
        let mut builder = self.client.list_objects_v2().bucket(bucket).delimiter("/");
        
        if !prefix.is_empty() {
            builder = builder.prefix(prefix);
        }

        let resp = builder
            .send()
            .await
            .map_err(|e| format!("Failed to list objects: {}", e))?;

        let mut objects = Vec::new();

        // Add folders (common prefixes)
        for common_prefix in resp.common_prefixes() {
            if let Some(p) = common_prefix.prefix() {
                // Get just the folder name without full path
                let name = if p.ends_with('/') {
                    let parts: Vec<&str> = p.trim_end_matches('/').split('/').collect();
                    if let Some(last) = parts.last() {
                        format!("{}/", last)
                    } else {
                        p.to_string()
                    }
                } else {
                    p.to_string()
                };

                objects.push(ObjectInfo {
                    key: name,
                    size: 0,
                    last_modified: String::new(),
                    e_tag: String::new(),
                    storage_class: String::new(),
                    is_folder: true,
                });
            }
        }

        // Add files
        for obj in resp.contents() {
            let key = obj.key().unwrap_or_default();
            
            // Skip the directory object itself if it exists
            if key == prefix {
                continue;
            }

            // Get just the filename
            let name = if let Some(last) = key.split('/').last() {
                last.to_string()
            } else {
                key.to_string()
            };

            // Format date properly
            let date = obj.last_modified()
                .map(|d| {
                    let secs = d.secs();
                    format!("{}", secs * 1000)
                })
                .unwrap_or_default();

            objects.push(ObjectInfo {
                key: name,
                size: obj.size().unwrap_or(0),
                last_modified: date,
                e_tag: obj.e_tag().unwrap_or_default().trim_matches('"').to_string(),
                storage_class: obj.storage_class().map(|s| s.as_str().to_string()).unwrap_or_else(|| "STANDARD".to_string()),
                is_folder: false,
            });
        }

        // Sort: folders first, then alphabetically
        objects.sort_by(|a, b| {
            if a.is_folder && !b.is_folder {
                std::cmp::Ordering::Less
            } else if !a.is_folder && b.is_folder {
                std::cmp::Ordering::Greater
            } else {
                a.key.cmp(&b.key)
            }
        });

        Ok(objects)
    }

    async fn put_object(&self, bucket: &str, key: &str, body: Vec<u8>) -> Result<(), String> {
        let byte_stream = aws_sdk_s3::primitives::ByteStream::from(body);
        
        self.client
            .put_object()
            .bucket(bucket)
            .key(key)
            .body(byte_stream)
            .send()
            .await
            .map_err(|e| format!("Failed to create object: {}", e))?;

        Ok(())
    }

    async fn download_file(
        &self, 
        app: &AppHandle, 
        bucket: &str, 
        key: &str, 
        download_path: &str
    ) -> Result<(), String> {
        let mut resp = self.client
            .get_object()
            .bucket(bucket)
            .key(key)
            .send()
            .await
            .map_err(|e| format!("Failed to start download: {}", e))?;

        let total_size = resp.content_length().unwrap_or(0) as u64;
        let file_name = key.split('/').last().unwrap_or(key).to_string();

        let mut file = tokio::fs::File::create(download_path)
            .await
            .map_err(|e| format!("Failed to create local file: {}", e))?;

        let mut loaded = 0;
        while let Some(bytes) = resp.body.try_next().await.map_err(|e| format!("Failed to read stream: {}", e))? {
            file.write_all(&bytes).await.map_err(|e| format!("Failed to write to local file: {}", e))?;
            loaded += bytes.len() as u64;

            let _ = app.emit("download-progress", ProgressEvent {
                file_name: file_name.clone(),
                loaded,
                total: total_size,
            });
        }

        Ok(())
    }

    async fn upload_file(
        &self,
        app: &AppHandle,
        bucket: &str,
        key: &str,
        file_path: &str,
    ) -> Result<(), String> {
        let mut file = File::open(file_path).map_err(|e| format!("Failed to open file: {}", e))?;
        let metadata = file.metadata().map_err(|e| format!("Failed to read metadata: {}", e))?;
        let total_size = metadata.len();
        
        let path = std::path::Path::new(file_path);
        let file_name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();

        // Read entire file for simple upload (for production, implement multipart for large files)
        let mut buffer = Vec::new();
        file.read_to_end(&mut buffer).map_err(|e| format!("Failed to read file: {}", e))?;

        let byte_stream = aws_sdk_s3::primitives::ByteStream::from(buffer);

        // Initial progress event
        let _ = app.emit("upload-progress", ProgressEvent {
            file_name: file_name.clone(),
            loaded: 0,
            total: total_size,
        });

        self.client
            .put_object()
            .bucket(bucket)
            .key(key)
            .body(byte_stream)
            .send()
            .await
            .map_err(|e| format!("Upload failed: {}", e))?;

        // Final progress event
        let _ = app.emit("upload-progress", ProgressEvent {
            file_name,
            loaded: total_size,
            total: total_size,
        });

        Ok(())
    }

    async fn delete_objects(&self, bucket: &str, keys: Vec<String>) -> Result<(), String> {
        let mut delete = aws_sdk_s3::types::Delete::builder();
        for key in keys {
            delete = delete.objects(
                aws_sdk_s3::types::ObjectIdentifier::builder()
                    .key(key)
                    .build()
                    .map_err(|e| e.to_string())?,
            );
        }

        self.client
            .delete_objects()
            .bucket(bucket)
            .delete(delete.build().map_err(|e| e.to_string())?)
            .send()
            .await
            .map_err(|e| format!("Failed to delete objects: {}", e))?;

        Ok(())
    }

    async fn copy_object(&self, bucket: &str, source_key: &str, dest_key: &str) -> Result<(), String> {
        let copy_source = format!("{}/{}", bucket, source_key);

        self.client
            .copy_object()
            .bucket(bucket)
            .copy_source(&copy_source)
            .key(dest_key)
            .send()
            .await
            .map_err(|e| format!("Failed to copy object: {}", e))?;

        Ok(())
    }

    async fn generate_presigned_url(&self, bucket: &str, key: &str, expires_in_secs: u32) -> Result<String, String> {
        let presigning_config = aws_sdk_s3::presigning::PresigningConfig::expires_in(Duration::from_secs(expires_in_secs as u64))
            .map_err(|e| format!("Failed to create presigning config: {}", e))?;

        let presigned_request = self.client
            .get_object()
            .bucket(bucket)
            .key(key)
            .presigned(presigning_config)
            .await
            .map_err(|e| format!("Failed to generate presigned URL: {}", e))?;

        Ok(presigned_request.uri().to_string())
    }

    async fn list_objects_recursive(&self, bucket: &str, prefix: &str) -> Result<Vec<String>, String> {
        let mut keys = Vec::new();
        let mut continuation_token: Option<String> = None;

        loop {
            let mut builder = self.client
                .list_objects_v2()
                .bucket(bucket)
                .prefix(prefix);

            if let Some(token) = &continuation_token {
                builder = builder.continuation_token(token);
            }

            let resp = builder
                .send()
                .await
                .map_err(|e| format!("Failed to list objects: {}", e))?;

            for obj in resp.contents() {
                if let Some(k) = obj.key() {
                    if !k.ends_with('/') {
                        keys.push(k.to_string());
                    }
                }
            }

            if resp.is_truncated().unwrap_or(false) {
                continuation_token = resp.next_continuation_token().map(|t| t.to_string());
            } else {
                break;
            }
        }

        Ok(keys)
    }

    async fn get_object_bytes(&self, bucket: &str, key: &str) -> Result<Vec<u8>, String> {
        let mut resp = self.client
            .get_object()
            .bucket(bucket)
            .key(key)
            .send()
            .await
            .map_err(|e| format!("Failed to get object: {}", e))?;

        let mut bytes = Vec::new();
        while let Some(chunk) = resp.body.try_next().await.map_err(|e| format!("Failed to read stream: {}", e))? {
            bytes.extend_from_slice(&chunk);
        }
        Ok(bytes)
    }
}
