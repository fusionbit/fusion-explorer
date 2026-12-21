use super::auth::CloudCredentials;
use ring::{
    aead, digest,
    rand::{SecureRandom, SystemRandom},
};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::SystemTime,
};
use tauri::{AppHandle, Manager, State};

const MAX_FILE: usize = 96 * 1024;
const BUDGET: u64 = 128 * 1024 * 1024;
const BATCH: usize = 128;

fn hash(data: &[u8]) -> String {
    hex::encode(digest::digest(&digest::SHA256, data))
}

fn directory(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map(|path| path.join("thumbnails-v1"))
        .map_err(|e| e.to_string())
}

pub struct Session {
    id: String,
    profile: String,
    key: aead::LessSafeKey,
    writes: usize,
}

impl Session {
    pub fn new(id: String, profile: &str, credentials: &CloudCredentials) -> Self {
        // Use the existing high-entropy storage credentials, never a stored cache password.
        let context = serde_json::to_vec(&("fusion-thumbnail-v1", profile, credentials)).unwrap();
        let secret = digest::digest(&digest::SHA256, &context);
        let key = aead::UnboundKey::new(&aead::AES_256_GCM, secret.as_ref()).unwrap();
        Self {
            id,
            profile: hash(profile.as_bytes()),
            key: aead::LessSafeKey::new(key),
            writes: 0,
        }
    }

    fn path(&self, root: &Path, version: &str) -> PathBuf {
        root.join(format!("{}-{}", self.profile, hash(version.as_bytes())))
    }

    fn read(&self, root: &Path, version: &str) -> Option<Vec<u8>> {
        let path = self.path(root, version);
        let metadata = path.symlink_metadata().ok()?;
        if !metadata.is_file() || metadata.len() > MAX_FILE as u64 {
            return None;
        }
        let mut bytes = fs::read(&path).ok()?;
        if bytes.len() < 12 {
            return None;
        }
        let (iv, sealed) = bytes.split_at_mut(12);
        let nonce = aead::Nonce::try_assume_unique_for_key(iv).ok()?;
        let image = self
            .key
            .open_in_place(nonce, aead::Aad::from(version.as_bytes()), sealed)
            .ok()?;
        if let Ok(file) = fs::OpenOptions::new().write(true).open(&path) {
            let _ = file.set_modified(SystemTime::now());
        }
        Some(image.to_vec())
    }

    fn save(&mut self, root: &Path, version: &str, mut image: Vec<u8>) -> io::Result<()> {
        if image.len() + 28 > MAX_FILE || !image.starts_with(b"\x89PNG\r\n\x1a\n") {
            return Err(io::Error::other("Invalid thumbnail"));
        }
        let mut iv = [0; 12];
        SystemRandom::new()
            .fill(&mut iv)
            .map_err(|_| io::Error::other("Random source unavailable"))?;
        self.key
            .seal_in_place_append_tag(
                aead::Nonce::assume_unique_for_key(iv),
                aead::Aad::from(version.as_bytes()),
                &mut image,
            )
            .map_err(|_| io::Error::other("Cannot seal thumbnail"))?;
        fs::create_dir_all(root)?;
        // Reserve space for the next batch to avoid a directory scan per image.
        if self.writes == 0 {
            prune(root, BUDGET - (MAX_FILE * BATCH) as u64, 8192 - BATCH)?;
        }
        let mut file = tempfile::NamedTempFile::new_in(root)?;
        file.write_all(&iv)?;
        file.write_all(&image)?;
        file.persist(self.path(root, version))?;
        self.writes = (self.writes + 1) % BATCH;
        Ok(())
    }
}

fn prune(root: &Path, budget: u64, count: usize) -> io::Result<()> {
    let mut files = Vec::new();
    let mut size = 0;
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        let meta = entry.metadata()?;
        if meta.is_file() {
            size += meta.len();
            files.push((meta.modified()?, entry.path(), meta.len()));
        }
    }
    files.sort_unstable();
    let mut remaining = files.len();
    for (_, path, len) in files {
        if size <= budget && remaining <= count {
            break;
        }
        fs::remove_file(path)?;
        size -= len;
        remaining -= 1;
    }
    Ok(())
}

#[derive(Default)]
pub struct Thumbnails(pub Mutex<Option<Session>>);

#[tauri::command]
pub async fn read_thumbnail(
    app: AppHandle,
    state: State<'_, Thumbnails>,
    session: String,
    version: String,
) -> Result<tauri::ipc::Response, String> {
    let root = directory(&app)?;
    let guard = state.0.lock().map_err(|e| e.to_string())?;
    let current = guard
        .as_ref()
        .filter(|s| s.id == session)
        .ok_or("Inactive session")?;
    Ok(tauri::ipc::Response::new(
        current.read(&root, &version).unwrap_or_default(),
    ))
}

#[tauri::command]
pub async fn save_thumbnail(
    app: AppHandle,
    state: State<'_, Thumbnails>,
    session: String,
    version: String,
    image: Vec<u8>,
) -> Result<(), String> {
    let root = directory(&app)?;
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    let current = guard
        .as_mut()
        .filter(|s| s.id == session)
        .ok_or("Inactive session")?;
    current
        .save(&root, &version, image)
        .map_err(|e| e.to_string())
}

pub fn remove_profile(app: &AppHandle, state: &Thumbnails, profile: &str) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    let prefix = hash(profile.as_bytes());
    if guard.as_ref().is_some_and(|s| s.profile == prefix) {
        *guard = None;
    }
    let root = directory(app)?;
    if root.exists() {
        for entry in fs::read_dir(root).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            if entry.file_name().to_string_lossy().starts_with(&prefix) {
                fs::remove_file(entry.path()).map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn clear_thumbnails(app: AppHandle, state: State<'_, Thumbnails>) -> Result<(), String> {
    let _guard = state.0.lock().map_err(|e| e.to_string())?;
    let root = directory(&app)?;
    if root.exists() {
        fs::remove_dir_all(root).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn end_thumbnail_session(
    state: State<'_, Thumbnails>,
    session: String,
) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if guard.as_ref().is_some_and(|s| s.id == session) {
        *guard = None;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open(id: &str, profile: &str, secret: &str) -> Session {
        Session::new(
            id.into(),
            profile,
            &CloudCredentials::Aws {
                access_key_id: "test".into(),
                secret_access_key: secret.into(),
                region: None,
                bucket_name: None,
                endpoint_url: None,
            },
        )
    }

    #[test]
    fn encrypted_cache_survives_reopen_but_rejects_other_versions_profiles_and_credentials() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let image = b"\x89PNG\r\n\x1a\nthumbnail".to_vec();
        let version = "../../bucket/photo.jpg#1";
        open("first", "work", "a")
            .save(root, version, image.clone())
            .unwrap();
        let reopened = open("second", "work", "a");
        let path = reopened.path(root, version);
        assert_eq!(path.parent(), Some(root));
        assert!(!path
            .file_name()
            .unwrap()
            .to_string_lossy()
            .contains("photo"));
        assert_ne!(fs::read(&path).unwrap(), image);
        assert_eq!(reopened.read(root, version), Some(image.clone()));
        assert!(reopened.read(root, "bucket/photo.jpg#2").is_none());
        assert!(open("third", "home", "a").read(root, version).is_none());
        assert!(open("fourth", "work", "b").read(root, version).is_none());
        let mut damaged = fs::read(&path).unwrap();
        damaged[15] ^= 1;
        fs::write(path, damaged).unwrap();
        assert!(reopened.read(root, version).is_none());
    }

    #[test]
    fn pruning_evicts_oldest_files_first_and_respects_both_limits() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for i in 1..=3 {
            let file = fs::File::create(root.join(i.to_string())).unwrap();
            file.set_len(10).unwrap();
            file.set_modified(SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(i * 60))
                .unwrap();
        }
        prune(root, 20, 3).unwrap();
        assert!(!root.join("1").exists());
        assert!(root.join("2").exists());
        prune(root, 20, 1).unwrap();
        assert!(!root.join("2").exists());
        assert!(root.join("3").exists());
    }
}
