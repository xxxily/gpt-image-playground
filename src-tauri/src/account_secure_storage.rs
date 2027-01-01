use keyring_core::{set_default_store, Entry, Error as KeyringError};
use std::sync::{Mutex, OnceLock};

const ACCOUNT_SESSION_SERVICE: &str = "site.anzz.gptimageplayground.account-gateway";
const ACCOUNT_SESSION_USER: &str = "account-session";
const MAX_ACCOUNT_SESSION_TOKEN_BYTES: usize = 4 * 1024;

static STORE_INITIALIZED: OnceLock<()> = OnceLock::new();
static STORE_INITIALIZATION_LOCK: Mutex<()> = Mutex::new(());

pub(crate) fn initialize_store() -> Result<(), String> {
    if STORE_INITIALIZED.get().is_some() {
        return Ok(());
    }
    let _guard = STORE_INITIALIZATION_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if STORE_INITIALIZED.get().is_some() {
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    let store = apple_native_keyring_store::keychain::Store::new()
        .map_err(|error| secure_storage_error("initialize", error))?;

    #[cfg(target_os = "windows")]
    let store = windows_native_keyring_store::Store::new()
        .map_err(|error| secure_storage_error("initialize", error))?;

    #[cfg(target_os = "linux")]
    let store = zbus_secret_service_keyring_store::Store::new()
        .map_err(|error| secure_storage_error("initialize", error))?;

    #[cfg(target_os = "android")]
    let store = android_native_keyring_store::Store::new()
        .map_err(|error| secure_storage_error("initialize", error))?;

    #[cfg(any(
        target_os = "macos",
        target_os = "windows",
        target_os = "linux",
        target_os = "android"
    ))]
    {
        set_default_store(store);
        let _ = STORE_INITIALIZED.set(());
        Ok(())
    }

    #[cfg(not(any(
        target_os = "macos",
        target_os = "windows",
        target_os = "linux",
        target_os = "android"
    )))]
    Err("secure_storage_unsupported".to_string())
}

fn account_session_entry() -> Result<Entry, String> {
    initialize_store()?;
    Entry::new(ACCOUNT_SESSION_SERVICE, ACCOUNT_SESSION_USER)
        .map_err(|error| secure_storage_error("open", error))
}

fn normalize_account_session_token(token: &str) -> Result<String, String> {
    let normalized = token.trim();
    if normalized.is_empty()
        || normalized.len() > MAX_ACCOUNT_SESSION_TOKEN_BYTES
        || !normalized.bytes().all(|byte| byte.is_ascii_graphic())
    {
        return Err("secure_storage_invalid_token".to_string());
    }
    Ok(normalized.to_string())
}

fn secure_storage_error(operation: &str, error: impl std::fmt::Display) -> String {
    log::warn!("account secure storage {operation} failed: {error}");
    format!("secure_storage_{operation}_failed")
}

fn read_account_session_token() -> Result<Option<String>, String> {
    match account_session_entry()?.get_password() {
        Ok(token) => normalize_account_session_token(&token).map(Some),
        Err(KeyringError::NoEntry) => Ok(None),
        Err(error) => Err(secure_storage_error("read", error)),
    }
}

fn write_account_session_token(token: Option<String>) -> Result<(), String> {
    let entry = account_session_entry()?;
    match token {
        Some(token) => entry
            .set_password(&normalize_account_session_token(&token)?)
            .map_err(|error| secure_storage_error("write", error)),
        None => match entry.delete_credential() {
            Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
            Err(error) => Err(secure_storage_error("delete", error)),
        },
    }
}

#[tauri::command]
pub async fn get_account_session_token() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(read_account_session_token)
        .await
        .map_err(|error| secure_storage_error("read_join", error))?
}

#[tauri::command]
pub async fn set_account_session_token(token: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || write_account_session_token(token))
        .await
        .map_err(|error| secure_storage_error("write_join", error))?
}

#[cfg(target_os = "android")]
#[allow(non_snake_case)]
#[unsafe(no_mangle)]
pub extern "system" fn Java_site_anzz_gptimageplayground_MainActivity_initAccountSecureStorage(
    env: jni::JNIEnv,
    _class: jni::objects::JObject,
    context: jni::objects::JObject,
) {
    use jni::objects::GlobalRef;
    use std::ffi::c_void;

    static ANDROID_CONTEXT_REF: OnceLock<Option<GlobalRef>> = OnceLock::new();
    ANDROID_CONTEXT_REF.get_or_init(|| match env.new_global_ref(&context) {
        Ok(context_ref) => match env.get_java_vm() {
            Ok(vm) => {
                let vm = vm.get_java_vm_pointer() as *mut c_void;
                unsafe {
                    ndk_context::initialize_android_context(vm, context_ref.as_obj().as_raw() as _);
                }
                Some(context_ref)
            }
            Err(error) => {
                log::error!("account secure storage could not access the Android VM: {error}");
                None
            }
        },
        Err(error) => {
            log::error!("account secure storage could not retain the Android context: {error}");
            None
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{normalize_account_session_token, MAX_ACCOUNT_SESSION_TOKEN_BYTES};

    #[test]
    fn normalizes_safe_opaque_tokens() {
        assert_eq!(
            normalize_account_session_token("  opaque-token_123  ").unwrap(),
            "opaque-token_123"
        );
    }

    #[test]
    fn rejects_empty_control_or_oversized_tokens() {
        assert!(normalize_account_session_token("   ").is_err());
        assert!(normalize_account_session_token("token\nvalue").is_err());
        assert!(
            normalize_account_session_token(&"a".repeat(MAX_ACCOUNT_SESSION_TOKEN_BYTES + 1))
                .is_err()
        );
    }
}
