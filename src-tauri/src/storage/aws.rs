use async_trait::async_trait;
use aws_sdk_s3::error::{ProvideErrorMetadata, SdkError};
use aws_sdk_s3::operation::head_object::HeadObjectOutput;
use aws_sdk_s3::primitives::{ByteStream, DateTime, DateTimeFormat, Length};
use aws_sdk_s3::types::{CommonPrefix, CompletedMultipartUpload, CompletedPart, Object};
use aws_sdk_s3::Client;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;
use std::time::Duration;

use super::{BucketInfo, ObjectInfo, StorageClient};
use crate::commands::transfer::ProgressEvent;

const MAX_SINGLE_COPY_SIZE: i64 = 5 * 1024 * 1024 * 1024;
const MAX_COPY_PARTS: i64 = 10_000;
const DEFAULT_COPY_PART_SIZE: i64 = 512 * 1024 * 1024;

pub struct AwsStorage {
    client: Client,
    bucket_name: Option<String>,
    compatible_service: Option<String>,
}

struct ObjectPage {
    objects: Vec<Object>,
    prefixes: Vec<CommonPrefix>,
    next: Option<String>,
    legacy: bool,
}

impl AwsStorage {
    pub fn new(client: Client, bucket_name: Option<String>) -> Self {
        Self { client, bucket_name, compatible_service: None }
    }

    pub fn new_compatible(client: Client, bucket_name: Option<String>, service: &str) -> Self {
        Self { client, bucket_name, compatible_service: Some(service.into()) }
    }

    async fn list_page(
        &self, bucket: &str, prefix: &str, delimiter: Option<&str>,
        marker: Option<&str>, legacy: bool, limit: Option<i32>,
    ) -> Result<ObjectPage, String> {
        if !legacy {
            let response = self.client.list_objects_v2().bucket(bucket).prefix(prefix)
                .set_delimiter(delimiter.map(str::to_owned)).set_continuation_token(marker.map(str::to_owned))
                .set_max_keys(limit).send().await;
            match response {
                Ok(page) => {
                    let next = if page.is_truncated().unwrap_or(false) {
                        let token = page.next_continuation_token().filter(|value| !value.is_empty());
                        if token.is_none() || token == marker {
                            return Err("The storage service returned an invalid continuation token.".into());
                        }
                        token.map(str::to_owned)
                    } else { None };
                    return Ok(ObjectPage { objects: page.contents().to_vec(), prefixes: page.common_prefixes().to_vec(), next, legacy: false });
                }
                Err(error) if self.compatible_service.is_some() && marker.is_none()
                    && (matches!(error.as_service_error().and_then(ProvideErrorMetadata::code), Some("NotImplemented" | "NotSupported" | "InvalidArgument"))
                        || error.raw_response().is_some_and(|r| matches!(r.status().as_u16(), 405 | 501))) => {}
                Err(error) => return Err(upload_error(&format!("Could not open {bucket}"), error)),
            }
        }
        // Older S3 servers may only implement the original ListObjects API.
        let page = self.client.list_objects().bucket(bucket).prefix(prefix)
            .set_delimiter(delimiter.map(str::to_owned)).set_marker(marker.map(str::to_owned))
            .set_max_keys(limit).send().await.map_err(|error| upload_error(&format!("Could not open {bucket}"), error))?;
        let next = if page.is_truncated().unwrap_or(false) {
            let token = page.next_marker().filter(|value| !value.is_empty()).or_else(|| page.contents().iter().filter_map(Object::key)
                .chain(page.common_prefixes().iter().filter_map(CommonPrefix::prefix)).max());
            if token.is_none() || token == marker {
                return Err("The storage service returned an invalid listing marker.".into());
            }
            token.map(str::to_owned)
        } else { None };
        Ok(ObjectPage { objects: page.contents().to_vec(), prefixes: page.common_prefixes().to_vec(), next, legacy: true })
    }

    async fn copy_large_file(
        &self,
        bucket: &str,
        source_key: &str,
        dest_key: &str,
        source: &HeadObjectOutput,
        size: i64,
        etag: &str,
    ) -> Result<(), String> {
        let tags = self.client
            .get_object_tagging()
            .bucket(bucket)
            .key(source_key)
            .send()
            .await;
        let tags = match tags {
            Ok(tags) => Some(tags),
            Err(e) if self.compatible_service.is_some() && (matches!(e.as_service_error().and_then(ProvideErrorMetadata::code), Some("NotImplemented" | "NotSupported" | "MethodNotAllowed")) || e.raw_response().is_some_and(|r| matches!(r.status().as_u16(), 405 | 501))) => None,
            Err(e) => return Err(format!("Could not read the source file tags: {e}")),
        };
        let tagging = tags.iter().flat_map(|response| response.tag_set()).map(|tag| {
            format!("{}={}", urlencoding::encode(tag.key()), urlencoding::encode(tag.value()))
        }).collect::<Vec<_>>().join("&");

        let upload = self.client
            .create_multipart_upload()
            .bucket(bucket)
            .key(dest_key)
            .set_tagging((!tagging.is_empty()).then_some(tagging))
            .set_storage_class(source.storage_class().cloned())
            .set_metadata(source.metadata().cloned())
            .set_cache_control(source.cache_control().map(str::to_owned))
            .set_content_disposition(source.content_disposition().map(str::to_owned))
            .set_content_encoding(source.content_encoding().map(str::to_owned))
            .set_content_language(source.content_language().map(str::to_owned))
            .set_content_type(source.content_type().map(str::to_owned))
            .set_website_redirect_location(source.website_redirect_location().map(str::to_owned))
            .set_expires(source.expires_string().and_then(|value| DateTime::from_str(value, DateTimeFormat::HttpDate).ok()))
            .send()
            .await
            .map_err(copy_error)?;
        let upload_id = upload.upload_id().ok_or("S3 did not return a multipart upload ID.")?;

        let result = async {
            let copy_source = copy_source(bucket, source_key);
            let part_size = DEFAULT_COPY_PART_SIZE.max((size - 1) / MAX_COPY_PARTS + 1);
            let mut parts = Vec::new();
            let mut start = 0;
            while start < size {
                let end = (start + part_size).min(size) - 1;
                let part_number = parts.len() as i32 + 1;
                let part = self.client
                    .upload_part_copy()
                    .bucket(bucket)
                    .key(dest_key)
                    .upload_id(upload_id)
                    .part_number(part_number)
                    .copy_source(&copy_source)
                    .copy_source_if_match(etag)
                    .copy_source_range(format!("bytes={start}-{end}"))
                    .send()
                    .await
                    .map_err(copy_error)?;
                let etag = part.copy_part_result()
                    .and_then(|result| result.e_tag())
                    .ok_or("S3 did not confirm a copied part.")?;
                parts.push(CompletedPart::builder().part_number(part_number).e_tag(etag).build());
                start = end + 1;
            }

            let completed = self.client
                .complete_multipart_upload()
                .bucket(bucket)
                .key(dest_key)
                .upload_id(upload_id)
                .if_none_match("*")
                .multipart_upload(CompletedMultipartUpload::builder().set_parts(Some(parts)).build())
                .send()
                .await
                .map_err(copy_error)?;
            completed.e_tag().ok_or("S3 did not confirm the completed copy.")?;
            Ok(())
        }.await;

        if let Err(reason) = result {
            if let Err(e) = self.client
                .abort_multipart_upload()
                .bucket(bucket)
                .key(dest_key)
                .upload_id(upload_id)
                .send()
                .await
            {
                return Err(format!("{reason} Could not clean up the incomplete copy: {e}"));
            }
            return Err(reason);
        }
        Ok(())
    }
}

fn copy_source(bucket: &str, key: &str) -> String {
    let encoded_key = key.split('/').map(|segment| urlencoding::encode(segment))
        .collect::<Vec<_>>().join("/");
    format!("{bucket}/{encoded_key}")
}

fn upload_error<E: ProvideErrorMetadata>(action: &str, error: SdkError<E>) -> String {
    let status = error.raw_response().map(|response| response.status().as_u16());
    let mut details = Vec::new();
    if let Some(status) = status {
        details.push(format!("HTTP {status}"));
    }
    if let Some(service_error) = error.as_service_error() {
        if let Some(code) = service_error.code() {
            details.push(code.to_owned());
        }
        if let Some(message) = service_error.message() {
            details.push(message.to_owned());
        }
    }
    if details.is_empty() {
        details.push(error.to_string());
    }
    format!("{action}: {}", details.join(" · "))
}

fn validate_object_key(key: &str) -> Result<(), String> {
    if key.len() > 1024 {
        return Err(format!("Destination object key is {} UTF-8 bytes; S3 allows at most 1024. Choose a shorter destination folder or source path.", key.len()));
    }
    Ok(())
}

fn copy_error<E: ProvideErrorMetadata>(error: SdkError<E>) -> String {
    let status = error.raw_response().map(|response| response.status().as_u16());
    if matches!(status, Some(409 | 412)) {
        return "The destination file already exists or the source file changed.".into();
    }
    let reason = error.as_service_error().and_then(ProvideErrorMetadata::message);
    match reason {
        Some(reason) => format!("Could not copy the source file: {reason}"),
        None => format!("Could not copy the source file: {error}"),
    }
}

#[async_trait]
impl StorageClient for AwsStorage {
    fn has_s3_uri(&self) -> bool { true }

    fn has_aws_arn(&self) -> bool { self.compatible_service.is_none() }

    async fn test_connection(&self) -> Result<(), String> {
        if let Some(bucket) = &self.bucket_name {
            self.list_page(bucket, "", None, None, false, Some(1)).await?;
            Ok(())
        } else {
            self.list_buckets().await.map(|_| ())
        }
    }

    async fn list_buckets(&self) -> Result<Vec<BucketInfo>, String> {
        if let Some(bucket_name) = &self.bucket_name {
            return Ok(vec![BucketInfo {
                name: bucket_name.clone(),
                creation_date: None,
            }]);
        }

        let resp = self.client
            .list_buckets()
            .send()
            .await
            .map_err(|error| {
                let reason = error.as_service_error().and_then(ProvideErrorMetadata::message);
                match reason {
                    Some(reason) => format!("Failed to list buckets: {reason}"),
                    None => format!("Failed to list buckets: {error}"),
                }
            })?;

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

    async fn list_objects(
        &self,
        bucket: &str,
        prefix: &str,
        folders_only: bool,
    ) -> Result<Vec<ObjectInfo>, String> {
        let mut objects = Vec::new();
        let mut marker = None;
        let mut legacy = false;
        loop {
            let page = self.list_page(bucket, prefix, Some("/"), marker.as_deref(), legacy, None).await?;
            for folder in &page.prefixes {
                if let Some(name) = folder.prefix().and_then(|path| path.strip_prefix(prefix)).filter(|name| !name.is_empty()) {
                    objects.push(ObjectInfo {
                        key: name.to_string(), size: 0, last_modified: String::new(),
                        e_tag: String::new(), storage_class: String::new(), is_folder: true,
                    });
                }
            }
            if !folders_only {
                for obj in &page.objects {
                    let key = obj.key().unwrap_or_default();
                    if key == prefix { continue; }
                    let name = key.rsplit('/').next().unwrap_or(key).to_string();
                    let date = obj.last_modified().map(|d| format!("{}", d.secs() * 1000)).unwrap_or_default();
                    objects.push(ObjectInfo {
                        key: name, size: obj.size().unwrap_or(0), last_modified: date,
                        e_tag: obj.e_tag().unwrap_or_default().trim_matches('"').to_string(),
                        storage_class: obj.storage_class().map(|s| s.as_str().to_string()).unwrap_or_else(|| "STANDARD".to_string()),
                        is_folder: false,
                    });
                }
            }
            legacy = page.legacy;
            marker = page.next;
            if marker.is_none() { break; }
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
        validate_object_key(key)?;
        let byte_stream = aws_sdk_s3::primitives::ByteStream::from(body);
        
        self.client
            .put_object()
            .bucket(bucket)
            .key(key)
            .body(byte_stream)
            .send()
            .await
            .map_err(|e| upload_error("Failed to create object", e))?;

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
        bucket: &str,
        key: &str,
        file_path: &str,
    ) -> Result<(), String> {
        validate_object_key(key)?;
        let size = tokio::fs::metadata(file_path).await.map_err(|e| e.to_string())?.len();
        let content_type = mime_guess::from_path(file_path).first_or_octet_stream().to_string();
        const PART_SIZE: u64 = 64 * 1024 * 1024;
        if size <= PART_SIZE {
            let body = ByteStream::from_path(file_path).await.map_err(|e| e.to_string())?;
            self.client.put_object().bucket(bucket).key(key).content_type(content_type)
                .body(body).send().await.map_err(|e| upload_error("Upload failed", e))?;
            return Ok(());
        }

        let part_size = PART_SIZE.max(size.div_ceil(10_000));
        let upload = self.client.create_multipart_upload().bucket(bucket).key(key)
            .content_type(content_type).send().await.map_err(|e| upload_error("Could not start multipart upload", e))?;
        let upload_id = upload.upload_id().ok_or("Missing multipart upload ID.")?;
        let result: Result<(), String> = async {
            let mut parts = Vec::new();
            let mut offset = 0;
            while offset < size {
                let length = part_size.min(size - offset);
                let body = ByteStream::read_from().path(file_path).offset(offset)
                    .length(Length::Exact(length)).build().await.map_err(|e| e.to_string())?;
                let number = parts.len() as i32 + 1;
                let response = self.client.upload_part().bucket(bucket).key(key)
                    .upload_id(upload_id).part_number(number).body(body)
                    .send().await.map_err(|e| upload_error(&format!("Could not upload part {number}"), e))?;
                let etag = response.e_tag().ok_or("Missing multipart part ETag.")?;
                parts.push(CompletedPart::builder().part_number(number).e_tag(etag).build());
                offset += length;
            }
            self.client.complete_multipart_upload().bucket(bucket).key(key).upload_id(upload_id)
                .multipart_upload(CompletedMultipartUpload::builder().set_parts(Some(parts)).build())
                .send().await.map_err(|e| upload_error("Could not complete multipart upload", e))?;
            Ok(())
        }.await;
        if result.is_err() {
            let _ = self.client.abort_multipart_upload().bucket(bucket).key(key)
                .upload_id(upload_id).send().await;
        }
        result
    }

    async fn delete_objects(&self, bucket: &str, keys: Vec<String>) -> Result<(), String> {
        for chunk in keys.chunks(1000) {
            let mut delete = aws_sdk_s3::types::Delete::builder();
            for key in chunk {
                delete = delete.objects(aws_sdk_s3::types::ObjectIdentifier::builder()
                    .key(key).build().map_err(|e| e.to_string())?);
            }
            let result = self.client.delete_objects().bucket(bucket)
                .delete(delete.build().map_err(|e| e.to_string())?).send().await;
            match result {
                Ok(response) => {
                    if let Some(error) = response.errors().first() {
                        return Err(format!("Could not delete {}: {}", error.key().unwrap_or("object"), error.message().unwrap_or("Storage service rejected deletion")));
                    }
                }
                Err(e) if self.compatible_service.is_some() && (matches!(e.as_service_error().and_then(ProvideErrorMetadata::code), Some("NotImplemented" | "NotSupported" | "MethodNotAllowed")) || e.raw_response().is_some_and(|r| matches!(r.status().as_u16(), 405 | 501))) => {
                    for key in chunk {
                        self.client.delete_object().bucket(bucket).key(key).send().await
                            .map_err(|e| upload_error("Failed to delete object", e))?;
                    }
                }
                Err(e) => return Err(upload_error("Failed to delete objects", e)),
            }
        }
        Ok(())
    }

    async fn copy_object(&self, bucket: &str, source_key: &str, dest_key: &str) -> Result<(), String> {
        let copy_source = copy_source(bucket, source_key);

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

    async fn move_file(&self, bucket: &str, source_key: &str, dest_key: &str) -> Result<(), String> {
        let source = self.client
            .head_object()
            .bucket(bucket)
            .key(source_key)
            .send()
            .await
            .map_err(|e| format!("Could not read the source file: {}", e))?;
        let etag = source.e_tag().ok_or("The source file has no ETag.")?;

        match self.client.head_object().bucket(bucket).key(dest_key).send().await {
            Ok(_) => return Err("A file with this name already exists at the destination.".into()),
            Err(e) if e.as_service_error().is_some_and(|err| err.is_not_found()) => {}
            Err(e) => return Err(format!("Could not check the destination: {}", e)),
        }

        let size = source.content_length().ok_or("The source file has no size.")?;
        if size > MAX_SINGLE_COPY_SIZE {
            self.copy_large_file(bucket, source_key, dest_key, &source, size, etag).await?;
        } else {
            let request = self.client
                .copy_object()
                .bucket(bucket)
                .copy_source(copy_source(bucket, source_key))
                .copy_source_if_match(etag)
                .key(dest_key)
                .set_storage_class(source.storage_class().cloned())
                .set_website_redirect_location(source.website_redirect_location().map(str::to_owned));
            let copied = if self.compatible_service.as_deref() == Some("r2") {
                request.customize().mutate_request(|request| {
                    request.headers_mut().insert("cf-copy-destination-if-none-match", "*");
                }).send().await
            } else {
                request.if_none_match("*").send().await
            }.map_err(copy_error)?;
            copied.copy_object_result()
                .and_then(|result| result.e_tag())
                .ok_or("S3 did not confirm the copied file.")?;
        }

        self.client
            .delete_object()
            .bucket(bucket)
            .key(source_key)
            .if_match(etag)
            .send()
            .await
            .map_err(|e| format!("Copied to the destination, but could not remove the original: {}", e))?;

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
        let mut marker = None;
        let mut legacy = false;
        loop {
            let page = self.list_page(bucket, prefix, None, marker.as_deref(), legacy, None).await?;
            keys.extend(page.objects.iter().filter_map(Object::key).filter(|key| !key.ends_with('/')).map(str::to_owned));
            legacy = page.legacy;
            marker = page.next;
            if marker.is_none() { break; }
        }

        Ok(keys)
    }

    async fn get_object_bytes(&self, bucket: &str, key: &str, limit: Option<usize>) -> Result<Vec<u8>, String> {
        let mut resp = self.client
            .get_object()
            .bucket(bucket)
            .key(key)
            .send()
            .await
            .map_err(|e| format!("Failed to get object: {}", e))?;

        let mut bytes = Vec::new();
        while let Some(chunk) = resp.body.try_next().await.map_err(|e| format!("Failed to read stream: {}", e))? {
            if limit.is_some_and(|max| bytes.len() + chunk.len() > max) {
                return Err("File exceeds the preview limit. Refresh the folder.".into());
            }
            bytes.extend_from_slice(&chunk);
        }
        Ok(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upload_errors_include_service_code_and_message() {
        use aws_sdk_s3::{config::http::HttpResponse, error::ErrorMetadata, operation::put_object::PutObjectError, primitives::SdkBody};

        let service_error = PutObjectError::generic(ErrorMetadata::builder()
            .code("AccessDenied").message("Write permission denied").build());
        let response = HttpResponse::new(403u16.try_into().unwrap(), SdkBody::empty());
        let message = upload_error("Upload failed", SdkError::service_error(service_error, response));
        assert_eq!(message, "Upload failed: HTTP 403 · AccessDenied · Write permission denied");
    }

    #[test]
    fn object_key_validation_uses_utf8_bytes_and_allows_nested_paths() {
        let nested = format!("{}BitClock.app/Contents/MacOS/BitClock", "folder/".repeat(100));
        assert!(validate_object_key(&nested).is_ok());
        assert!(validate_object_key(&"é".repeat(512)).is_ok());
        assert!(validate_object_key(&"é".repeat(513)).unwrap_err().contains("1026 UTF-8 bytes"));
    }

    #[tokio::test]
    async fn scoped_profile_lists_its_bucket_without_aws_discovery() {
        let client = Client::from_conf(
            aws_sdk_s3::Config::builder()
                .behavior_version_latest()
                .region(aws_config::Region::new("us-east-1"))
                .endpoint_url("http://127.0.0.1:1")
                .build(),
        );
        let storage = AwsStorage::new(client, Some("private-bucket".into()));

        let buckets = storage.list_buckets().await.unwrap();

        assert_eq!(buckets.len(), 1);
        assert_eq!(buckets[0].name, "private-bucket");
    }
    #[tokio::test]
    #[ignore = "requires a local MinIO server"]
    async fn minio_compatible_storage_operations() {
        use crate::commands::client::create_aws_client;
        let endpoint = std::env::var("FUSION_MINIO_ENDPOINT").unwrap();
        let client = create_aws_client("integration-user", "integration-password", &Some("us-east-1".into()), &Some(endpoint), true, true, None).await.unwrap();
        let bucket = format!("test-{}", uuid::Uuid::new_v4().simple());
        client.create_bucket().bucket(&bucket).send().await.unwrap();
        let discovery = AwsStorage::new_compatible(client.clone(), None, "minio");
        assert!(discovery.list_buckets().await.unwrap().iter().any(|b| b.name == bucket));
        let storage = AwsStorage::new_compatible(client, Some(bucket.clone()), "minio");
        storage.test_connection().await.unwrap();
        storage.put_object(&bucket, "folder/a + #.txt", b"hello".to_vec()).await.unwrap();
        assert!(storage.list_objects(&bucket, "", true).await.unwrap().iter().any(|o| o.key == "folder/"));
        let legacy = storage.list_page(&bucket, "", Some("/"), None, true, None).await.unwrap();
        assert!(legacy.prefixes.iter().any(|prefix| prefix.prefix() == Some("folder/")));
        assert_eq!(storage.get_object_bytes(&bucket, "folder/a + #.txt", Some(5)).await.unwrap(), b"hello");
        let signed = storage.generate_presigned_url(&bucket, "folder/a + #.txt", 60).await.unwrap();
        let response = reqwest::get(signed).await.unwrap();
        assert!(response.status().is_success(), "Signed request returned {}", response.status());
        assert_eq!(response.bytes().await.unwrap().as_ref(), b"hello");
        storage.move_file(&bucket, "folder/a + #.txt", "folder/renamed.txt").await.unwrap();
        assert_eq!(storage.list_objects_recursive(&bucket, "").await.unwrap(), vec!["folder/renamed.txt"]);
        let file = tempfile::NamedTempFile::new().unwrap();
        let large_size = 64 * 1024 * 1024 + 1;
        file.as_file().set_len(large_size).unwrap();
        storage.upload_file(&bucket, "large.bin", file.path().to_str().unwrap()).await.unwrap();
        let large = storage.get_object_bytes(&bucket, "large.bin", Some(large_size as usize)).await.unwrap();
        assert_eq!(large.len() as u64, large_size);
        storage.delete_objects(&bucket, vec!["large.bin".into()]).await.unwrap();
        storage.delete_objects(&bucket, vec!["folder/renamed.txt".into()]).await.unwrap();
        assert!(storage.list_objects(&bucket, "", false).await.unwrap().is_empty());
    }

}
