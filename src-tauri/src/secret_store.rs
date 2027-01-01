use std::sync::Mutex;

use keyring_core::{Entry, Error as KeyringError};

const SECRET_STORE_SERVICE: &str = "site.anzz.gptimageplayground.secret-store";
const SECRET_STORE_INDEX_ENTRY: &str = "__index__";
const ALLOWED_KEY_PREFIXES: &[&str] = &["provider_api_key:", "s3_secret:", "proxy_credential:"];
const MAX_KEY_SUFFIX_LEN: usize = 128;
const MAX_SECRET_VALUE_BYTES: usize = 16 * 1024;
const MAX_INDEXED_KEYS: usize = 512;

static INDEX_LOCK: Mutex<()> = Mutex::new(());

trait SecretBackend {
    fn get(&self, entry_key: &str) -> Result<Option<String>, String>;
    fn set(&self, entry_key: &str, value: &str) -> Result<(), String>;
    fn delete(&self, entry_key: &str) -> Result<(), String>;
}

struct OsKeyringBackend;

impl OsKeyringBackend {
    fn open_entry(&self, entry_key: &str) -> Result<Entry, String> {
        crate::account_secure_storage::initialize_store()?;
        Entry::new(SECRET_STORE_SERVICE, entry_key)
            .map_err(|error| secret_store_error("open", error))
    }
}

impl SecretBackend for OsKeyringBackend {
    fn get(&self, entry_key: &str) -> Result<Option<String>, String> {
        match self.open_entry(entry_key)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(KeyringError::NoEntry) => Ok(None),
            Err(error) => Err(secret_store_error("read", error)),
        }
    }

    fn set(&self, entry_key: &str, value: &str) -> Result<(), String> {
        self.open_entry(entry_key)?
            .set_password(value)
            .map_err(|error| secret_store_error("write", error))
    }

    fn delete(&self, entry_key: &str) -> Result<(), String> {
        match self.open_entry(entry_key)?.delete_credential() {
            Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
            Err(error) => Err(secret_store_error("delete", error)),
        }
    }
}

fn secret_store_error(operation: &str, error: impl std::fmt::Display) -> String {
    log::warn!("secret store {operation} failed: {error}");
    format!("secret_store_{operation}_failed")
}

pub fn validate_secret_key(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed != raw || trimmed.is_empty() {
        return Err("secret_store_invalid_key".to_string());
    }

    let Some(prefix) = ALLOWED_KEY_PREFIXES
        .iter()
        .find(|prefix| trimmed.starts_with(**prefix))
    else {
        return Err("secret_store_invalid_key".to_string());
    };

    let suffix = &trimmed[prefix.len()..];
    if suffix.is_empty() || suffix.len() > MAX_KEY_SUFFIX_LEN || suffix.contains("..") {
        return Err("secret_store_invalid_key".to_string());
    }
    if !suffix.bytes().all(is_allowed_key_suffix_byte) {
        return Err("secret_store_invalid_key".to_string());
    }

    Ok(trimmed.to_string())
}

pub fn validate_secret_prefix(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed != raw || trimmed.is_empty() {
        return Err("secret_store_invalid_prefix".to_string());
    }

    let Some(prefix) = ALLOWED_KEY_PREFIXES
        .iter()
        .find(|prefix| trimmed.starts_with(**prefix))
    else {
        return Err("secret_store_invalid_prefix".to_string());
    };

    let suffix = &trimmed[prefix.len()..];
    if suffix.len() > MAX_KEY_SUFFIX_LEN || suffix.contains("..") {
        return Err("secret_store_invalid_prefix".to_string());
    }
    if !suffix.bytes().all(is_allowed_key_suffix_byte) {
        return Err("secret_store_invalid_prefix".to_string());
    }

    Ok(trimmed.to_string())
}

fn validate_secret_value(raw: &str) -> Result<String, String> {
    if raw.is_empty()
        || raw.len() > MAX_SECRET_VALUE_BYTES
        || raw.chars().any(|ch| ch.is_control())
    {
        return Err("secret_store_invalid_value".to_string());
    }
    Ok(raw.to_string())
}

fn is_allowed_key_suffix_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'@' | b':')
}

fn load_index(backend: &impl SecretBackend) -> Result<Vec<String>, String> {
    let Some(raw) = backend.get(SECRET_STORE_INDEX_ENTRY)? else {
        return Ok(Vec::new());
    };
    let parsed: Vec<String> = serde_json::from_str(&raw).unwrap_or_default();
    let mut keys: Vec<String> = parsed
        .into_iter()
        .filter(|key| validate_secret_key(key).is_ok())
        .collect();
    keys.sort();
    keys.dedup();
    Ok(keys)
}

fn save_index(backend: &impl SecretBackend, keys: &[String]) -> Result<(), String> {
    if keys.is_empty() {
        return backend.delete(SECRET_STORE_INDEX_ENTRY);
    }
    let serialized =
        serde_json::to_string(keys).map_err(|error| secret_store_error("serialize_index", error))?;
    backend.set(SECRET_STORE_INDEX_ENTRY, &serialized)
}

fn get_with_backend(backend: &impl SecretBackend, key: &str) -> Result<Option<String>, String> {
    let validated_key = validate_secret_key(key)?;
    match backend.get(&validated_key)? {
        Some(value) => validate_secret_value(&value).map(Some),
        None => Ok(None),
    }
}

fn set_with_backend(backend: &impl SecretBackend, key: &str, value: &str) -> Result<(), String> {
    let validated_key = validate_secret_key(key)?;
    let validated_value = validate_secret_value(value)?;

    let _guard = INDEX_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut keys = load_index(backend)?;
    if !keys.iter().any(|existing| existing == &validated_key) && keys.len() >= MAX_INDEXED_KEYS {
        return Err("secret_store_capacity_exceeded".to_string());
    }

    backend.set(&validated_key, &validated_value)?;

    if !keys.iter().any(|existing| existing == &validated_key) {
        keys.push(validated_key);
        keys.sort();
        save_index(backend, &keys)?;
    }

    Ok(())
}

fn delete_with_backend(backend: &impl SecretBackend, key: &str) -> Result<(), String> {
    let validated_key = validate_secret_key(key)?;

    let _guard = INDEX_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    backend.delete(&validated_key)?;

    let mut keys = load_index(backend)?;
    let original_len = keys.len();
    keys.retain(|existing| existing != &validated_key);
    if keys.len() != original_len {
        save_index(backend, &keys)?;
    }

    Ok(())
}

fn clear_prefix_with_backend(backend: &impl SecretBackend, prefix: &str) -> Result<(), String> {
    let validated_prefix = validate_secret_prefix(prefix)?;

    let _guard = INDEX_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let keys = load_index(backend)?;
    let mut remaining = Vec::with_capacity(keys.len());

    for key in keys {
        if key.starts_with(&validated_prefix) {
            backend.delete(&key)?;
        } else {
            remaining.push(key);
        }
    }

    save_index(backend, &remaining)
}

#[tauri::command]
pub async fn secret_store_get(key: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || get_with_backend(&OsKeyringBackend, &key))
        .await
        .map_err(|error| secret_store_error("read_join", error))?
}

#[tauri::command]
pub async fn secret_store_set(key: String, value: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || set_with_backend(&OsKeyringBackend, &key, &value))
        .await
        .map_err(|error| secret_store_error("write_join", error))?
}

#[tauri::command]
pub async fn secret_store_delete(key: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || delete_with_backend(&OsKeyringBackend, &key))
        .await
        .map_err(|error| secret_store_error("delete_join", error))?
}

#[tauri::command]
pub async fn secret_store_clear_prefix(prefix: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        clear_prefix_with_backend(&OsKeyringBackend, &prefix)
    })
    .await
    .map_err(|error| secret_store_error("clear_join", error))?
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::sync::Mutex;

    use super::{
        clear_prefix_with_backend, delete_with_backend, get_with_backend, set_with_backend,
        validate_secret_key, validate_secret_prefix, SecretBackend, MAX_SECRET_VALUE_BYTES,
    };

    #[derive(Default)]
    struct InMemorySecretBackend {
        entries: Mutex<HashMap<String, String>>,
    }

    impl SecretBackend for InMemorySecretBackend {
        fn get(&self, entry_key: &str) -> Result<Option<String>, String> {
            Ok(self.entries.lock().unwrap().get(entry_key).cloned())
        }

        fn set(&self, entry_key: &str, value: &str) -> Result<(), String> {
            self.entries
                .lock()
                .unwrap()
                .insert(entry_key.to_string(), value.to_string());
            Ok(())
        }

        fn delete(&self, entry_key: &str) -> Result<(), String> {
            self.entries.lock().unwrap().remove(entry_key);
            Ok(())
        }
    }

    #[test]
    fn validates_allowed_secret_key_namespaces() {
        assert_eq!(
            validate_secret_key("provider_api_key:openai-main").unwrap(),
            "provider_api_key:openai-main"
        );
        assert_eq!(
            validate_secret_key("s3_secret:default.bucket_1").unwrap(),
            "s3_secret:default.bucket_1"
        );
        assert_eq!(
            validate_secret_key("proxy_credential:user@proxy:8080").unwrap(),
            "proxy_credential:user@proxy:8080"
        );

        let rejected = [
            "",
            "provider_api_key:",
            "account-session",
            "__index__",
            "other_namespace:key",
            "provider_api_key:../escape",
            "provider_api_key:bad/slash",
            "provider_api_key:has space",
            "provider_api_key:has\nnewline",
            " provider_api_key:leading-space",
            "provider_api_key:*",
        ];
        for key in rejected {
            assert!(
                validate_secret_key(key).is_err(),
                "expected invalid secret key to be rejected: {key:?}"
            );
        }
    }

    #[test]
    fn validates_clear_prefix_whitelist() {
        assert!(validate_secret_prefix("provider_api_key:").is_ok());
        assert!(validate_secret_prefix("provider_api_key:ep-1").is_ok());
        assert!(validate_secret_prefix("s3_secret:").is_ok());
        assert!(validate_secret_prefix("proxy_credential:").is_ok());

        for bad in ["", "*", "__index__", "account", "provider_api_key", "s3_secret:.."] {
            assert!(
                validate_secret_prefix(bad).is_err(),
                "expected invalid clear prefix to be rejected: {bad:?}"
            );
        }
    }

    #[test]
    fn supports_set_get_delete_and_clear_prefix_roundtrip() {
        let backend = InMemorySecretBackend::default();

        assert_eq!(
            get_with_backend(&backend, "provider_api_key:ep-1").unwrap(),
            None
        );

        set_with_backend(&backend, "provider_api_key:ep-1", "sk-live-1").unwrap();
        set_with_backend(&backend, "provider_api_key:ep-2", "sk-live-2").unwrap();
        set_with_backend(&backend, "s3_secret:primary", "aws-secret-1").unwrap();

        assert_eq!(
            get_with_backend(&backend, "provider_api_key:ep-1").unwrap().as_deref(),
            Some("sk-live-1")
        );
        assert_eq!(
            get_with_backend(&backend, "s3_secret:primary").unwrap().as_deref(),
            Some("aws-secret-1")
        );

        // Single delete removes only target key
        delete_with_backend(&backend, "provider_api_key:ep-1").unwrap();
        assert_eq!(
            get_with_backend(&backend, "provider_api_key:ep-1").unwrap(),
            None
        );
        assert_eq!(
            get_with_backend(&backend, "provider_api_key:ep-2").unwrap().as_deref(),
            Some("sk-live-2")
        );

        // Prefix clear removes matching namespace without touching other namespaces
        clear_prefix_with_backend(&backend, "provider_api_key:").unwrap();
        assert_eq!(
            get_with_backend(&backend, "provider_api_key:ep-2").unwrap(),
            None
        );
        assert_eq!(
            get_with_backend(&backend, "s3_secret:primary").unwrap().as_deref(),
            Some("aws-secret-1")
        );

        // Rejects invalid / oversized values
        assert!(set_with_backend(&backend, "s3_secret:bad", "").is_err());
        assert!(set_with_backend(&backend, "s3_secret:bad", "line1\nline2").is_err());
        assert!(set_with_backend(
            &backend,
            "s3_secret:bad",
            &"x".repeat(MAX_SECRET_VALUE_BYTES + 1)
        )
        .is_err());
    }
}
