//! Files that are too large for the database: saves, maps, replays and match checkpoints.
//! A local folder or an S3-compatible bucket such as Cloudflare R2, chosen by `STORAGE_URL`.
use anyhow::{Context, Result};
use object_store::{ObjectStore, ObjectStoreExt, path::Path};
use std::sync::Arc;

#[derive(Clone)]
pub struct Storage {
    store: Arc<dyn ObjectStore>,
    prefix: Path,
}

impl Storage {
    /// S3 credentials come from `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT` and `AWS_REGION`.
    pub fn open(url: &str) -> Result<Self> {
        let url: reqwest::Url = url.parse().context("STORAGE_URL is not a valid address")?;
        if let Ok(folder) = url.to_file_path() {
            std::fs::create_dir_all(folder).context("cannot create the storage folder")?;
        }
        let options = std::env::vars().filter(|(name, _)| name.starts_with("AWS_"));
        let (store, prefix) = object_store::parse_url_opts(&url, options.map(|(k, v)| (k.to_lowercase(), v)))?;
        Ok(Self {
            store: store.into(),
            prefix,
        })
    }

    fn at(&self, key: &str) -> Path {
        key.split('/').fold(self.prefix.clone(), |path, part| path.join(part))
    }

    pub async fn put(&self, key: &str, bytes: Vec<u8>) -> Result<()> {
        self.store.put(&self.at(key), bytes.into()).await?;
        Ok(())
    }

    pub async fn get(&self, key: &str) -> Result<Vec<u8>> {
        Ok(self.store.get(&self.at(key)).await?.bytes().await?.into())
    }

    /// Losing track of an old file wastes space but harms nobody, so a failure is only logged.
    pub async fn delete(&self, key: &str) {
        if let Err(error) = self.store.delete(&self.at(key)).await {
            tracing::warn!(%error, key, "could not delete a stored file");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn keeps_files_in_a_folder() {
        let folder = tempfile::tempdir().unwrap();
        let storage = Storage::open(&format!("file://{}/new", folder.path().display())).unwrap();
        storage.put("saves/a", vec![1, 2, 3]).await.unwrap();
        assert_eq!(storage.get("saves/a").await.unwrap(), [1, 2, 3]);
        assert!(folder.path().join("new/saves/a").exists());
        storage.delete("saves/a").await;
        assert!(storage.get("saves/a").await.is_err());
    }
}
