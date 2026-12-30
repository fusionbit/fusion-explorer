use async_trait::async_trait;
use reqwest::{Client, Method, RequestBuilder};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use std::time::{SystemTime, UNIX_EPOCH};
use jsonwebtoken::{encode, EncodingKey, Header, Algorithm};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use base64::{Engine as _, engine::general_purpose::STANDARD as b64};

use super::{BucketInfo, ObjectInfo, StorageClient};
use crate::commands::transfer::ProgressEvent;

#[derive(Deserialize)]
struct ServiceAccount {
    client_email: String,
    private_key: String,
    project_id: String,
}

#[derive(Serialize)]
struct Claims<'a> {
    iss: &'a str,
    scope: &'a str,
    aud: &'a str,
    exp: u64,
    iat: u64,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
}

#[derive(Deserialize)]
struct GcsBucketList {
    items: Option<Vec<GcsBucket>>,
}

#[derive(Deserialize)]
#[allow(non_snake_case)]
struct GcsBucket {
    name: String,
    timeCreated: Option<String>,
}

#[derive(Deserialize)]
struct GcsObjectList {
    items: Option<Vec<GcsObject>>,
    prefixes: Option<Vec<String>>,
    #[serde(rename = "nextPageToken")]
    next_page_token: Option<String>,
}

#[derive(Deserialize)]
struct GcsObjectVersion {
    generation: String,
    metageneration: String,
}

#[derive(Deserialize)]
struct GcsRewriteResponse {
    done: bool,
    #[serde(rename = "rewriteToken")]
    rewrite_token: Option<String>,
}

#[derive(Deserialize)]
#[allow(non_snake_case)]
struct GcsObject {
    name: String,
    size: String,
    updated: Option<String>,
    etag: Option<String>,
    storageClass: Option<String>,
}

pub struct GcpStorage {
    client: Client,
    project_id: String,
    service_account: ServiceAccount,
    token: tokio::sync::RwLock<Option<(String, u64)>>, // access_token, expiry_timestamp
}

impl GcpStorage {
    pub async fn new(service_account_json: &str) -> Result<Self, String> {
        let service_account: ServiceAccount = serde_json::from_str(service_account_json)
            .map_err(|e| format!("Invalid service account JSON: {}", e))?;
        
        let client = Client::new();
        
        Ok(Self {
            project_id: service_account.project_id.clone(),
            client,
            service_account,
            token: tokio::sync::RwLock::new(None),
        })
    }

    async fn get_token(&self) -> Result<String, String> {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
        
        {
            let token_lock = self.token.read().await;
            if let Some((token, expiry)) = &*token_lock {
                if now < *expiry - 60 { // buffer of 60 seconds
                    return Ok(token.clone());
                }
            }
        }

        let claims = Claims {
            iss: &self.service_account.client_email,
            scope: "https://www.googleapis.com/auth/cloud-platform",
            aud: "https://oauth2.googleapis.com/token",
            exp: now + 3600,
            iat: now,
        };

        let mut header = Header::new(Algorithm::RS256);
        header.typ = Some("JWT".to_string());

        let encoding_key = EncodingKey::from_rsa_pem(self.service_account.private_key.as_bytes())
            .map_err(|e| format!("Invalid private key: {}", e))?;

        let jwt = encode(&header, &claims, &encoding_key)
            .map_err(|e| format!("Failed to sign JWT: {}", e))?;

        let params = [
            ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
            ("assertion", &jwt),
        ];

        let resp = self.client.post("https://oauth2.googleapis.com/token")
            .form(&params)
            .send()
            .await
            .map_err(|e| format!("Token request failed: {}", e))?;

        if !resp.status().is_success() {
            let error = resp.text().await.unwrap_or_default();
            return Err(format!("Failed to get token: {}", error));
        }

        let token_resp: TokenResponse = resp.json().await.map_err(|e| format!("Invalid token response: {}", e))?;
        
        let new_token = token_resp.access_token.clone();
        let expiry = now + token_resp.expires_in;

        let mut token_lock = self.token.write().await;
        *token_lock = Some((new_token.clone(), expiry));

        Ok(new_token)
    }

    async fn req(&self, method: Method, url: &str) -> Result<RequestBuilder, String> {
        let token = self.get_token().await?;
        Ok(self.client.request(method, url).bearer_auth(token))
    }

    async fn rewrite_object(
        &self,
        bucket: &str,
        source_key: &str,
        dest_key: &str,
        source_version: Option<&GcsObjectVersion>,
    ) -> Result<(), String> {
        let url = format!(
            "https://storage.googleapis.com/storage/v1/b/{}/o/{}/rewriteTo/b/{}/o/{}",
            bucket, encode_uri(source_key), bucket, encode_uri(dest_key)
        );
        let mut rewrite_token = None;
        loop {
            let mut request = self.req(Method::POST, &url).await?;
            if let Some(version) = source_version {
                request = request.query(&[
                    ("ifGenerationMatch", "0"),
                    ("ifSourceGenerationMatch", version.generation.as_str()),
                    ("ifSourceMetagenerationMatch", version.metageneration.as_str()),
                ]);
            }
            if let Some(token) = &rewrite_token {
                request = request.query(&[("rewriteToken", token)]);
            }

            let response = request.send().await.map_err(|e| e.to_string())?;
            if source_version.is_some() && response.status() == reqwest::StatusCode::PRECONDITION_FAILED {
                return Err("The destination file already exists or the source file changed.".into());
            }
            let result: GcsRewriteResponse = response
                .error_for_status().map_err(|e| format!("Could not copy the source file: {}", e))?
                .json().await.map_err(|e| e.to_string())?;
            if result.done {
                return Ok(());
            }
            rewrite_token = Some(result.rewrite_token.ok_or("Cloud Storage did not finish copying the file.")?);
        }
    }
}

fn encode_uri(path: &str) -> String {
    utf8_percent_encode(path, NON_ALPHANUMERIC).to_string()
}

#[async_trait]
impl StorageClient for GcpStorage {
    async fn object_url(&self, bucket: &str, key: &str) -> Result<String, String> {
        Ok(format!("https://storage.googleapis.com/{}/{}", encode_uri(bucket), encode_uri(key)))
    }

    async fn list_buckets(&self) -> Result<Vec<BucketInfo>, String> {
        let url = format!("https://storage.googleapis.com/storage/v1/b?project={}", self.project_id);
        
        let resp = self.req(Method::GET, &url).await?.send().await.map_err(|e| e.to_string())?;
        
        if !resp.status().is_success() {
            return Err(format!("Failed to list buckets: {}", resp.text().await.unwrap_or_default()));
        }

        let data: GcsBucketList = resp.json().await.map_err(|e| e.to_string())?;
        
        let result = data.items.unwrap_or_default()
            .into_iter()
            .map(|b| BucketInfo {
                name: b.name,
                creation_date: b.timeCreated,
            })
            .collect();

        Ok(result)
    }

    async fn list_objects(
        &self,
        bucket: &str,
        prefix: &str,
        folders_only: bool,
    ) -> Result<Vec<ObjectInfo>, String> {
        let url = format!("https://storage.googleapis.com/storage/v1/b/{}/o", bucket);
        let mut objects = Vec::new();
        let mut page_token = None;
        loop {
            let mut request = self.req(Method::GET, &url).await?
                .query(&[("delimiter", "/"), ("prefix", prefix)]);
            if folders_only {
                request = request.query(&[("fields", "prefixes,nextPageToken")]);
            }
            if let Some(token) = &page_token {
                request = request.query(&[("pageToken", token)]);
            }
            let response = request.send().await.map_err(|e| e.to_string())?;
            if !response.status().is_success() {
                return Err(format!("Failed to list objects: {}", response.text().await.unwrap_or_default()));
            }
            let data: GcsObjectList = response.json().await.map_err(|e| e.to_string())?;
            for folder in data.prefixes.unwrap_or_default() {
                if let Some(name) = folder.strip_prefix(prefix) {
                    objects.push(ObjectInfo {
                        key: name.to_string(),
                        size: 0,
                        last_modified: String::new(),
                        e_tag: String::new(),
                        storage_class: String::new(),
                        is_folder: true,
                    });
                }
            }
            if folders_only {
                page_token = data.next_page_token;
                if page_token.is_some() {
                    continue;
                }
                break;
            }

            if let Some(items) = data.items {
                for obj in items {
                    // Skip the directory object itself if it exists
                    if obj.name == prefix {
                        continue;
                    }

                    // Get just the filename
                    let name = if let Some(last) = obj.name.split('/').last() {
                        last.to_string()
                    } else {
                        obj.name.clone()
                    };

                    let mut ts = 0;
                    if let Some(ref updated) = obj.updated {
                        if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(updated) {
                            ts = dt.timestamp_millis();
                        }
                    }

                    objects.push(ObjectInfo {
                        key: name,
                        size: obj.size.parse().unwrap_or(0),
                        last_modified: if ts > 0 { ts.to_string() } else { String::new() },
                        e_tag: obj.etag.unwrap_or_default(),
                        storage_class: obj.storageClass.unwrap_or_else(|| "STANDARD".to_string()),
                        is_folder: false,
                    });
                }
            }

            page_token = data.next_page_token;
            if page_token.is_none() {
                break;
            }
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
        let url = format!(
            "https://storage.googleapis.com/upload/storage/v1/b/{}/o?uploadType=media&name={}",
            bucket, encode_uri(key)
        );

        let resp = self.req(Method::POST, &url).await?
            .header("Content-Type", "application/octet-stream")
            .body(body)
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            return Err(format!("Failed to upload object: {}", resp.text().await.unwrap_or_default()));
        }

        Ok(())
    }

    async fn download_file(
        &self, 
        app: &AppHandle, 
        bucket: &str, 
        key: &str, 
        download_path: &str
    ) -> Result<(), String> {
        let url = format!(
            "https://storage.googleapis.com/storage/v1/b/{}/o/{}?alt=media",
            bucket, encode_uri(key)
        );

        let mut resp = self.req(Method::GET, &url).await?.send().await.map_err(|e| e.to_string())?;
        
        if !resp.status().is_success() {
            return Err(format!("Failed to download object: {}", resp.text().await.unwrap_or_default()));
        }

        let total_size = resp.content_length().unwrap_or(0);
        let file_name = key.split('/').last().unwrap_or(key).to_string();

        let mut file = tokio::fs::File::create(download_path)
            .await
            .map_err(|e| format!("Failed to create local file: {}", e))?;

        let mut loaded = 0;
        while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
            file.write_all(&chunk).await.map_err(|e| e.to_string())?;
            loaded += chunk.len() as u64;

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
        bucket: &str,
        key: &str,
        file_path: &str,
    ) -> Result<(), String> {
        let file = tokio::fs::File::open(file_path).await.map_err(|e| format!("Failed to open file: {e}"))?;
        let size = file.metadata().await.map_err(|e| e.to_string())?.len();
        let stream = futures::stream::try_unfold(file, |mut file| async move {
            let mut buffer = vec![0u8; 256 * 1024];
            let read = file.read(&mut buffer).await?;
            buffer.truncate(read);
            Ok::<_, std::io::Error>((read > 0).then_some((buffer, file)))
        });

        let url = format!(
            "https://storage.googleapis.com/upload/storage/v1/b/{}/o?uploadType=media&name={}",
            bucket, encode_uri(key)
        );

        let content_type = mime_guess::from_path(file_path).first_or_octet_stream().to_string();

        let resp = self.req(Method::POST, &url).await?
            .header("Content-Type", content_type)
            .header("Content-Length", size)
            .body(reqwest::Body::wrap_stream(stream))
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            return Err(format!("Failed to upload file: {}", resp.text().await.unwrap_or_default()));
        }

        Ok(())
    }

    async fn delete_objects(&self, bucket: &str, keys: Vec<String>) -> Result<(), String> {
        for key in keys {
            let url = format!(
                "https://storage.googleapis.com/storage/v1/b/{}/o/{}",
                bucket, encode_uri(&key)
            );
            
            let resp = self.req(Method::DELETE, &url).await?.send().await.map_err(|e| e.to_string())?;
            if !resp.status().is_success() {
                return Err(format!("Failed to delete object {}: {}", key, resp.text().await.unwrap_or_default()));
            }
        }
        Ok(())
    }

    async fn copy_object(&self, bucket: &str, source_key: &str, dest_key: &str) -> Result<(), String> {
        self.rewrite_object(bucket, source_key, dest_key, None).await
    }

    async fn move_file(&self, bucket: &str, source_key: &str, dest_key: &str) -> Result<(), String> {
        let url = format!(
            "https://storage.googleapis.com/storage/v1/b/{}/o/{}",
            bucket, encode_uri(source_key)
        );
        let version: GcsObjectVersion = self.req(Method::GET, &url).await?
            .query(&[("fields", "generation,metageneration")])
            .send().await
            .and_then(|response| response.error_for_status())
            .map_err(|e| format!("Could not read the source file: {}", e))?
            .json().await.map_err(|e| e.to_string())?;

        self.rewrite_object(bucket, source_key, dest_key, Some(&version)).await?;

        self.req(Method::DELETE, &url).await?
            .query(&[
                ("ifGenerationMatch", &version.generation),
                ("ifMetagenerationMatch", &version.metageneration),
            ])
            .send().await
            .and_then(|response| response.error_for_status())
            .map_err(|e| format!("Copied to the destination, but could not remove the original: {}", e))?;
        Ok(())
    }

    async fn generate_presigned_url(&self, bucket: &str, key: &str, expires_in_secs: u32) -> Result<String, String> {
        // GCS signed URLs require V4 signing
        let now = chrono::Utc::now().timestamp();
        let expires = now + expires_in_secs as i64;
        
        let method = "GET";
        let content_md5 = "";
        let content_type = "";
        let canonical_headers = "";
        let canonical_resource = format!("/{}/{}", bucket, key);

        let string_to_sign = format!(
            "{}\n{}\n{}\n{}\n{}{}",
            method, content_md5, content_type, expires, canonical_headers, canonical_resource
        );

        let encoding_key = EncodingKey::from_rsa_pem(self.service_account.private_key.as_bytes())
            .map_err(|e| format!("Invalid private key: {}", e))?;

        let signature = jsonwebtoken::crypto::sign(
            string_to_sign.as_bytes(),
            &encoding_key,
            Algorithm::RS256
        ).map_err(|e| format!("Failed to sign URL: {}", e))?;

        let signature_b64 = b64.encode(signature);

        let url = format!(
            "https://storage.googleapis.com{}?GoogleAccessId={}&Expires={}&Signature={}",
            canonical_resource,
            encode_uri(&self.service_account.client_email),
            expires,
            encode_uri(&signature_b64)
        );

        Ok(url)
    }

    async fn list_objects_recursive(&self, bucket: &str, prefix: &str) -> Result<Vec<String>, String> {
        let token = self.get_token().await?;
        let mut keys = Vec::new();
        let mut page_token: Option<String> = None;

        loop {
            let mut url = format!(
                "https://storage.googleapis.com/storage/v1/b/{}/o?prefix={}",
                bucket,
                utf8_percent_encode(prefix, NON_ALPHANUMERIC)
            );

            if let Some(ref pt) = page_token {
                url.push_str(&format!("&pageToken={}", utf8_percent_encode(pt, NON_ALPHANUMERIC)));
            }

            let resp = self.client
                .get(&url)
                .bearer_auth(&token)
                .send()
                .await
                .map_err(|e| format!("Failed to list objects: {}", e))?;

            let body: serde_json::Value = resp.json()
                .await
                .map_err(|e| format!("Failed to parse response: {}", e))?;

            if let Some(items) = body["items"].as_array() {
                for item in items {
                    if let Some(name) = item["name"].as_str() {
                        if !name.ends_with('/') {
                            keys.push(name.to_string());
                        }
                    }
                }
            }

            match body["nextPageToken"].as_str() {
                Some(pt) => page_token = Some(pt.to_string()),
                None => break,
            }
        }

        Ok(keys)
    }

    async fn get_object_bytes(&self, bucket: &str, key: &str, limit: Option<usize>) -> Result<Vec<u8>, String> {
        let url = format!(
            "https://storage.googleapis.com/storage/v1/b/{}/o/{}?alt=media",
            bucket,
            utf8_percent_encode(key, NON_ALPHANUMERIC)
        );

        let token = self.get_token().await?;

        let mut resp = self.client
            .get(&url)
            .bearer_auth(&token)
            .send()
            .await
            .map_err(|e| format!("Failed to get object: {}", e))?;

        if !resp.status().is_success() {
            return Err(format!("Failed to get object: HTTP {}", resp.status()));
        }

        let mut bytes = Vec::new();
        while let Some(chunk) = resp.chunk().await.map_err(|e| format!("Failed to read object bytes: {e}"))? {
            if limit.is_some_and(|max| bytes.len() + chunk.len() > max) {
                return Err("File exceeds the preview limit. Refresh the folder.".into());
            }
            bytes.extend_from_slice(&chunk);
        }
        Ok(bytes)
    }
}
