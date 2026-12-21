use async_trait::async_trait;

pub mod aws;
pub mod gcp;

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct BucketInfo {
    pub name: String,
    pub creation_date: Option<String>,
}

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct ObjectInfo {
    pub key: String,
    pub size: i64,
    pub last_modified: String,
    pub e_tag: String,
    pub storage_class: String,
    pub is_folder: bool,
}

#[async_trait]
pub trait StorageClient: Send + Sync {
    async fn list_buckets(&self) -> Result<Vec<BucketInfo>, String>;
    
    async fn list_objects(
        &self,
        bucket: &str,
        prefix: &str,
        folders_only: bool,
    ) -> Result<Vec<ObjectInfo>, String>;
    
    async fn put_object(&self, bucket: &str, key: &str, body: Vec<u8>) -> Result<(), String>;
    
    // For downloads, we might want a stream or similar, but let's define simplified ones
    // Or we can just handle the file writing inside the trait
    async fn download_file(
        &self, 
        app: &tauri::AppHandle, 
        bucket: &str, 
        key: &str, 
        download_path: &str
    ) -> Result<(), String>;

    async fn upload_file(
        &self,
        bucket: &str,
        key: &str,
        file_path: &str,
    ) -> Result<(), String>;

    async fn delete_objects(&self, bucket: &str, keys: Vec<String>) -> Result<(), String>;
    
    async fn copy_object(&self, bucket: &str, source_key: &str, dest_key: &str) -> Result<(), String>;

    async fn move_file(&self, bucket: &str, source_key: &str, dest_key: &str) -> Result<(), String>;
    
    async fn generate_presigned_url(&self, bucket: &str, key: &str, expires_in_secs: u32) -> Result<String, String>;

    async fn get_object_bytes(&self, bucket: &str, key: &str, limit: Option<usize>) -> Result<Vec<u8>, String>;

    async fn list_objects_recursive(&self, bucket: &str, prefix: &str) -> Result<Vec<String>, String>;
}
