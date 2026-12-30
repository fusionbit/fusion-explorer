use async_trait::async_trait;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use chrono::{SecondsFormat, Utc};
use reqwest::{Client, Method, Response, Url};
use ring::hmac;
use serde::Deserialize;
use std::{collections::BTreeMap, time::Duration};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use super::{BucketInfo, ObjectInfo, StorageClient};
use crate::commands::transfer::ProgressEvent;

const VERSION: &str = "2021-12-02";
const BLOCK_SIZE: u64 = 16 * 1024 * 1024;

#[derive(Default, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Enumeration {
    #[serde(default)]
    containers: Containers,
    #[serde(default)]
    blobs: Blobs,
    #[serde(default)]
    next_marker: String,
}

#[derive(Default, Deserialize)]
struct Containers {
    #[serde(rename = "Container", default)]
    items: Vec<NamedResource>,
}

#[derive(Default, Deserialize)]
struct Blobs {
    #[serde(rename = "Blob", default)]
    items: Vec<Blob>,
    #[serde(rename = "BlobPrefix", default)]
    prefixes: Vec<NamedResource>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct NamedResource {
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Blob {
    name: String,
    properties: BlobProperties,
}

#[derive(Deserialize)]
struct BlobProperties {
    #[serde(rename = "Content-Length", default)]
    size: i64,
    #[serde(rename = "Last-Modified", default)]
    modified: String,
    #[serde(rename = "Etag", default)]
    etag: String,
    #[serde(rename = "AccessTier", default)]
    tier: String,
}

pub struct AzureStorage {
    client: Client,
    account: String,
    endpoint: Url,
    key: hmac::Key,
    container: Option<String>,
}

impl AzureStorage {
    pub fn new(account: &str, key: &str, container: Option<String>) -> Result<Self, String> {
        if !(3..=24).contains(&account.len())
            || !account
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        {
            return Err(
                "Enter a valid Azure storage account name (3–24 lowercase letters or digits)."
                    .into(),
            );
        }
        let key = STANDARD
            .decode(key)
            .map_err(|_| "The Azure storage key must be base64 encoded.")?;
        if key.is_empty() {
            return Err("Enter an Azure storage account access key.".into());
        }
        Ok(Self {
            client: Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(15))
                .build()
                .map_err(|e| e.to_string())?,
            account: account.to_owned(),
            endpoint: Url::parse(&format!("https://{account}.blob.core.windows.net/"))
                .map_err(|_| "Invalid Azure account.")?,
            key: hmac::Key::new(hmac::HMAC_SHA256, &key),
            container,
        })
    }

    fn url(&self, container: Option<&str>, key: Option<&str>) -> Result<Url, String> {
        let mut url = self.endpoint.clone();
        if let Some(container) = container {
            if container.is_empty()
                || container.contains('/')
                || container == "."
                || container == ".."
            {
                return Err("Invalid Azure container name.".into());
            }
            let mut path = url.path_segments_mut().map_err(|_| "Invalid Azure URL.")?;
            path.pop_if_empty().push(container);
            if let Some(key) = key {
                if key.is_empty() || key.split('/').any(|part| part == "." || part == "..") {
                    return Err("Invalid Azure blob name.".into());
                }
                path.extend(key.split('/'));
            }
        }
        Ok(url)
    }

    fn signature(&self, value: &str) -> String {
        STANDARD.encode(hmac::sign(&self.key, value.as_bytes()).as_ref())
    }

    // Azure Shared Key authentication signs standard request fields, sorted x-ms
    // headers, and the encoded path with decoded, sorted query parameters.
    async fn request(
        &self,
        method: Method,
        url: Url,
        extra: &[(&str, &str)],
        body: Option<Vec<u8>>,
    ) -> Result<Response, String> {
        let mut headers = BTreeMap::new();
        headers.insert(
            "x-ms-date".to_string(),
            Utc::now().format("%a, %d %b %Y %H:%M:%S GMT").to_string(),
        );
        headers.insert("x-ms-version".to_string(), VERSION.to_owned());
        for (name, value) in extra {
            headers.insert(name.to_lowercase(), value.to_string());
        }
        if let Some(body) = &body {
            headers.insert("content-length".into(), body.len().to_string());
        }
        let mut signed = format!("{}\n", method.as_str());
        for name in [
            "content-encoding",
            "content-language",
            "content-length",
            "content-md5",
            "content-type",
            "date",
            "if-modified-since",
            "if-match",
            "if-none-match",
            "if-unmodified-since",
            "range",
        ] {
            let value = headers.get(name).map(String::as_str).unwrap_or_default();
            if name != "content-length" || value != "0" {
                signed.push_str(value);
            }
            signed.push('\n');
        }
        for (name, value) in headers.iter().filter(|(name, _)| name.starts_with("x-ms-")) {
            signed.push_str(&format!("{name}:{}\n", value.trim()));
        }
        signed.push_str(&format!("/{}{}", self.account, url.path()));
        let mut query = BTreeMap::<String, Vec<String>>::new();
        for (name, value) in url.query_pairs() {
            query
                .entry(name.to_lowercase())
                .or_default()
                .push(value.into_owned());
        }
        for (name, mut values) in query {
            values.sort();
            signed.push_str(&format!("\n{name}:{}", values.join(",")));
        }
        let authorization = format!("SharedKey {}:{}", self.account, self.signature(&signed));
        let mut request = self
            .client
            .request(method, url)
            .header("authorization", authorization);
        for (name, value) in headers {
            request = request.header(name, value);
        }
        if let Some(body) = body {
            request = request.body(body);
        }
        let response = request
            .send()
            .await
            .map_err(|e| format!("Azure request failed: {}", e.without_url()))?;
        if response.status().is_success() {
            return Ok(response);
        }
        let code = response
            .headers()
            .get("x-ms-error-code")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("Request failed");
        Err(format!(
            "Azure Storage HTTP {}: {code}",
            response.status().as_u16()
        ))
    }

    async fn enumeration(&self, url: Url) -> Result<Enumeration, String> {
        let response = self.request(Method::GET, url, &[], None).await?;
        let text = response
            .text()
            .await
            .map_err(|e| e.without_url().to_string())?;
        quick_xml::de::from_str(&text).map_err(|_| "Could not read Azure storage listing.".into())
    }

    async fn list_page(
        &self,
        container: &str,
        prefix: &str,
        delimiter: bool,
        marker: &str,
        limit: Option<&str>,
    ) -> Result<Enumeration, String> {
        let mut url = self.url(Some(container), None)?;
        {
            let mut query = url.query_pairs_mut();
            query
                .append_pair("restype", "container")
                .append_pair("comp", "list")
                .append_pair("prefix", prefix);
            if delimiter {
                query.append_pair("delimiter", "/");
            }
            if !marker.is_empty() {
                query.append_pair("marker", marker);
            }
            if let Some(limit) = limit {
                query.append_pair("maxresults", limit);
            }
        }
        self.enumeration(url).await
    }

    async fn put_blob(
        &self,
        bucket: &str,
        key: &str,
        body: Vec<u8>,
        content_type: &str,
    ) -> Result<(), String> {
        self.request(
            Method::PUT,
            self.url(Some(bucket), Some(key))?,
            &[
                ("x-ms-blob-type", "BlockBlob"),
                ("content-type", content_type),
            ],
            Some(body),
        )
        .await?;
        Ok(())
    }

    async fn copy_blob(
        &self,
        bucket: &str,
        source: &str,
        destination: &str,
        source_etag: Option<&str>,
    ) -> Result<(), String> {
        if source == destination {
            return Err("Choose a different destination.".into());
        }
        let source_url = self.url(Some(bucket), Some(source))?;
        let dest_url = self.url(Some(bucket), Some(destination))?;
        let mut headers = vec![("x-ms-copy-source", source_url.as_str())];
        if let Some(etag) = source_etag {
            headers.extend([("x-ms-source-if-match", etag), ("if-none-match", "*")]);
        }
        let response = self
            .request(Method::PUT, dest_url.clone(), &headers, Some(Vec::new()))
            .await?;
        let copy_id = header(&response, "x-ms-copy-id")
            .ok_or("Azure did not return a copy ID.")?
            .to_owned();
        let mut status = header(&response, "x-ms-copy-status")
            .unwrap_or_default()
            .to_owned();
        for _ in 0..300 {
            match status.as_str() {
                "success" => return Ok(()),
                "pending" => {}
                _ => {
                    return Err(format!(
                        "Azure could not complete the blob copy ({status})."
                    ))
                }
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
            let result = self
                .request(Method::HEAD, dest_url.clone(), &[], None)
                .await?;
            if header(&result, "x-ms-copy-id") != Some(copy_id.as_str()) {
                return Err("The destination copy changed before completion.".into());
            }
            status = header(&result, "x-ms-copy-status")
                .unwrap_or_default()
                .to_owned();
        }
        Err("Azure copy is still pending. The original blob has been retained.".into())
    }
}

fn header<'a>(response: &'a Response, name: &str) -> Option<&'a str> {
    response.headers().get(name)?.to_str().ok()
}

#[async_trait]
impl StorageClient for AzureStorage {
    async fn object_url(&self, bucket: &str, key: &str) -> Result<String, String> {
        Ok(self.url(Some(bucket), Some(key))?.to_string())
    }

    async fn test_connection(&self) -> Result<(), String> {
        if let Some(container) = &self.container {
            self.list_page(container, "", false, "", Some("1")).await?;
        } else {
            self.list_buckets().await?;
        }
        Ok(())
    }

    async fn list_buckets(&self) -> Result<Vec<BucketInfo>, String> {
        if let Some(container) = &self.container {
            return Ok(vec![BucketInfo {
                name: container.clone(),
                creation_date: None,
            }]);
        }
        let mut marker = String::new();
        let mut result = Vec::new();
        loop {
            let mut url = self.url(None, None)?;
            url.query_pairs_mut()
                .append_pair("comp", "list")
                .append_pair("marker", &marker);
            let page = self.enumeration(url).await?;
            result.extend(page.containers.items.into_iter().map(|item| BucketInfo {
                name: item.name,
                creation_date: None,
            }));
            marker = page.next_marker;
            if marker.is_empty() {
                return Ok(result);
            }
        }
    }

    async fn list_objects(
        &self,
        bucket: &str,
        prefix: &str,
        folders_only: bool,
    ) -> Result<Vec<ObjectInfo>, String> {
        let mut marker = String::new();
        let mut result = BTreeMap::new();
        loop {
            let page = self.list_page(bucket, prefix, true, &marker, None).await?;
            for folder in page.blobs.prefixes {
                if let Some(name) = folder
                    .name
                    .strip_prefix(prefix)
                    .filter(|name| !name.is_empty())
                {
                    result.insert(
                        name.to_string(),
                        ObjectInfo {
                            key: name.to_string(),
                            size: 0,
                            last_modified: String::new(),
                            e_tag: String::new(),
                            storage_class: String::new(),
                            is_folder: true,
                        },
                    );
                }
            }
            for blob in page.blobs.items {
                let Some(name) = blob
                    .name
                    .strip_prefix(prefix)
                    .filter(|name| !name.is_empty())
                else {
                    continue;
                };
                let is_folder = name.ends_with('/');
                if folders_only && !is_folder {
                    continue;
                }
                result
                    .entry(name.to_string())
                    .or_insert_with(|| ObjectInfo {
                        key: name.to_string(),
                        size: blob.properties.size,
                        last_modified: chrono::DateTime::parse_from_rfc2822(
                            &blob.properties.modified,
                        )
                        .map(|d| d.timestamp_millis().to_string())
                        .unwrap_or_default(),
                        e_tag: blob.properties.etag.trim_matches('"').to_owned(),
                        storage_class: blob.properties.tier,
                        is_folder,
                    });
            }
            marker = page.next_marker;
            if marker.is_empty() {
                break;
            }
        }
        let mut objects: Vec<_> = result.into_values().collect();
        objects.sort_by(|a, b| b.is_folder.cmp(&a.is_folder).then(a.key.cmp(&b.key)));
        Ok(objects)
    }

    async fn put_object(&self, bucket: &str, key: &str, body: Vec<u8>) -> Result<(), String> {
        self.put_blob(bucket, key, body, "application/octet-stream")
            .await
    }

    async fn download_file(
        &self,
        app: &AppHandle,
        bucket: &str,
        key: &str,
        download_path: &str,
    ) -> Result<(), String> {
        let mut response = self
            .request(Method::GET, self.url(Some(bucket), Some(key))?, &[], None)
            .await?;
        let total = response.content_length().unwrap_or(0);
        let mut file = tokio::fs::File::create(download_path)
            .await
            .map_err(|e| e.to_string())?;
        let mut loaded = 0;
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|e| e.without_url().to_string())?
        {
            file.write_all(&chunk).await.map_err(|e| e.to_string())?;
            loaded += chunk.len() as u64;
            let _ = app.emit(
                "download-progress",
                ProgressEvent {
                    file_name: key.rsplit('/').next().unwrap_or(key).to_owned(),
                    loaded,
                    total,
                },
            );
        }
        Ok(())
    }

    async fn upload_file(&self, bucket: &str, key: &str, file_path: &str) -> Result<(), String> {
        let mut file = tokio::fs::File::open(file_path)
            .await
            .map_err(|e| e.to_string())?;
        let size = file.metadata().await.map_err(|e| e.to_string())?.len();
        let content_type = mime_guess::from_path(file_path)
            .first_or_octet_stream()
            .to_string();
        if size <= BLOCK_SIZE {
            let mut body = Vec::new();
            file.read_to_end(&mut body)
                .await
                .map_err(|e| e.to_string())?;
            return self.put_blob(bucket, key, body, &content_type).await;
        }
        let block_size = BLOCK_SIZE.max(size.div_ceil(50_000));
        if block_size > 128 * 1024 * 1024 {
            return Err("File is too large for the current Azure upload implementation.".into());
        }
        let url = self.url(Some(bucket), Some(key))?;
        let upload_id = uuid::Uuid::new_v4();
        let mut blocks = String::from("<BlockList>");
        let mut remaining = size;
        let mut index = 0u32;
        while remaining > 0 {
            let count = remaining.min(block_size) as usize;
            let mut body = vec![0; count];
            file.read_exact(&mut body)
                .await
                .map_err(|e| e.to_string())?;
            let id = STANDARD.encode(format!("{upload_id}-{index:08}"));
            let mut block_url = url.clone();
            block_url
                .query_pairs_mut()
                .append_pair("comp", "block")
                .append_pair("blockid", &id);
            self.request(Method::PUT, block_url, &[], Some(body))
                .await?;
            blocks.push_str(&format!("<Latest>{id}</Latest>"));
            remaining -= count as u64;
            index += 1;
        }
        blocks.push_str("</BlockList>");
        let mut commit = url;
        commit.query_pairs_mut().append_pair("comp", "blocklist");
        self.request(
            Method::PUT,
            commit,
            &[
                ("content-type", "application/xml"),
                ("x-ms-blob-content-type", &content_type),
            ],
            Some(blocks.into_bytes()),
        )
        .await?;
        Ok(())
    }

    async fn delete_objects(&self, bucket: &str, keys: Vec<String>) -> Result<(), String> {
        for key in keys {
            self.request(
                Method::DELETE,
                self.url(Some(bucket), Some(&key))?,
                &[],
                None,
            )
            .await?;
        }
        Ok(())
    }

    async fn copy_object(
        &self,
        bucket: &str,
        source_key: &str,
        dest_key: &str,
    ) -> Result<(), String> {
        self.copy_blob(bucket, source_key, dest_key, None).await
    }

    async fn move_file(
        &self,
        bucket: &str,
        source_key: &str,
        dest_key: &str,
    ) -> Result<(), String> {
        let url = self.url(Some(bucket), Some(source_key))?;
        let source = self.request(Method::HEAD, url.clone(), &[], None).await?;
        let etag = header(&source, "etag").ok_or("Azure did not return a source ETag.")?;
        self.copy_blob(bucket, source_key, dest_key, Some(etag))
            .await?;
        self.request(Method::DELETE, url, &[("if-match", etag)], None)
            .await
            .map_err(|e| {
                format!("Copied to destination, but the original could not be deleted: {e}")
            })?;
        Ok(())
    }

    async fn generate_presigned_url(
        &self,
        bucket: &str,
        key: &str,
        expires_in_secs: u32,
    ) -> Result<String, String> {
        let mut url = self.url(Some(bucket), Some(key))?;
        let expiry = (Utc::now() + chrono::Duration::seconds(i64::from(expires_in_secs)))
            .to_rfc3339_opts(SecondsFormat::Secs, true);
        let resource = format!("/blob/{}/{}/{}", self.account, bucket, key);
        let protocol = if url.scheme() == "https" {
            "https"
        } else {
            "https,http"
        };
        let signed = [
            "r", "", &expiry, &resource, "", "", protocol, VERSION, "b", "", "", "", "", "", "", "",
        ]
        .join("\n");
        let signature = self.signature(&signed);
        url.query_pairs_mut()
            .append_pair("sp", "r")
            .append_pair("se", &expiry)
            .append_pair("spr", protocol)
            .append_pair("sv", VERSION)
            .append_pair("sr", "b")
            .append_pair("sig", &signature);
        Ok(url.to_string())
    }

    async fn get_object_bytes(
        &self,
        bucket: &str,
        key: &str,
        limit: Option<usize>,
    ) -> Result<Vec<u8>, String> {
        let mut response = self
            .request(Method::GET, self.url(Some(bucket), Some(key))?, &[], None)
            .await?;
        let mut result = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|e| e.without_url().to_string())?
        {
            if limit.is_some_and(|max| result.len() + chunk.len() > max) {
                return Err("File exceeds the preview limit. Refresh the folder.".into());
            }
            result.extend_from_slice(&chunk);
        }
        Ok(result)
    }

    async fn list_objects_recursive(
        &self,
        bucket: &str,
        prefix: &str,
    ) -> Result<Vec<String>, String> {
        let mut result = Vec::new();
        let mut marker = String::new();
        loop {
            let page = self.list_page(bucket, prefix, false, &marker, None).await?;
            result.extend(
                page.blobs
                    .items
                    .into_iter()
                    .map(|blob| blob.name)
                    .filter(|key| !key.ends_with('/')),
            );
            marker = page.next_marker;
            if marker.is_empty() {
                return Ok(result);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn listing_deserializes_prefixes_and_blobs() {
        let xml = r#"<EnumerationResults><Blobs><BlobPrefix><Name>folder/</Name></BlobPrefix><Blob><Name>a.txt</Name><Properties><Last-Modified>Fri, 26 Jun 2015 23:39:12 GMT</Last-Modified><Etag>abc</Etag><Content-Length>12</Content-Length><AccessTier>Hot</AccessTier></Properties></Blob><BlobPrefix><Name>second/</Name></BlobPrefix></Blobs><NextMarker /></EnumerationResults>"#;
        let page: Enumeration = quick_xml::de::from_str(xml).unwrap();
        assert_eq!(page.blobs.prefixes.len(), 2);
        assert_eq!(page.blobs.items[0].properties.size, 12);
        assert!(page.next_marker.is_empty());
    }

    #[tokio::test]
    #[ignore = "requires a local Azurite emulator"]
    async fn azurite_storage_operations() {
        // The published Azurite development key is a public test fixture.
        let key = "Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==";
        let mut storage = AzureStorage::new("devstoreaccount1", key, None).unwrap();
        storage.endpoint = Url::parse(&std::env::var("FUSION_AZURITE_ENDPOINT").unwrap()).unwrap();
        let bucket = format!("test-{}", uuid::Uuid::new_v4().simple());
        let mut url = storage.url(Some(&bucket), None).unwrap();
        url.query_pairs_mut().append_pair("restype", "container");
        storage
            .request(Method::PUT, url, &[], Some(Vec::new()))
            .await
            .unwrap();
        assert!(storage
            .list_buckets()
            .await
            .unwrap()
            .iter()
            .any(|b| b.name == bucket));
        storage.container = Some(bucket.clone());
        storage.test_connection().await.unwrap();
        let source = "folder/a + #.txt";
        storage
            .put_object(&bucket, source, b"hello".to_vec())
            .await
            .unwrap();
        storage
            .put_object(&bucket, "empty/", Vec::new())
            .await
            .unwrap();
        let root = storage.list_objects(&bucket, "", true).await.unwrap();
        assert!(root.iter().any(|o| o.key == "folder/" && o.is_folder));
        assert!(root.iter().any(|o| o.key == "empty/" && o.is_folder));
        let objects = storage
            .list_objects(&bucket, "folder/", false)
            .await
            .unwrap();
        assert!(objects.iter().any(|o| o.key == "a + #.txt" && o.size == 5));
        assert_eq!(
            storage
                .get_object_bytes(&bucket, source, Some(5))
                .await
                .unwrap(),
            b"hello"
        );
        assert!(storage
            .get_object_bytes(&bucket, source, Some(4))
            .await
            .is_err());
        let signed = storage
            .generate_presigned_url(&bucket, source, 60)
            .await
            .unwrap();
        let response = storage.client.get(signed).send().await.unwrap();
        assert!(
            response.status().is_success(),
            "SAS request returned {}",
            response.status()
        );
        assert_eq!(response.bytes().await.unwrap().as_ref(), b"hello");
        storage
            .move_file(&bucket, source, "folder/renamed.txt")
            .await
            .unwrap();
        assert_eq!(
            storage.list_objects_recursive(&bucket, "").await.unwrap(),
            vec!["folder/renamed.txt"]
        );
        let file = tempfile::NamedTempFile::new().unwrap();
        file.as_file().set_len(BLOCK_SIZE + 1).unwrap();
        storage
            .upload_file(&bucket, "large.bin", file.path().to_str().unwrap())
            .await
            .unwrap();
        let large = storage
            .get_object_bytes(&bucket, "large.bin", Some((BLOCK_SIZE + 1) as usize))
            .await
            .unwrap();
        assert_eq!(large.len() as u64, BLOCK_SIZE + 1);
        storage
            .delete_objects(&bucket, vec!["large.bin".into()])
            .await
            .unwrap();
        storage
            .delete_objects(&bucket, vec!["folder/renamed.txt".into(), "empty/".into()])
            .await
            .unwrap();
        assert!(storage
            .list_objects(&bucket, "", false)
            .await
            .unwrap()
            .is_empty());
    }
}
