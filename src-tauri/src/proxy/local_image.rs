use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::proxy::error::ProxyError;

const IMAGE_BASE_DIR_NAME: &str = "generated-images";
const STORAGE_POLICY_FILE_NAME: &str = "image-storage-policy.json";
const MAX_FILENAME_BYTES: usize = 255;
pub const MAX_SAVE_IMAGE_BYTES: usize = 50 * 1024 * 1024;
const ALLOWED_IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "webp", "gif"];
const SENSITIVE_DIR_SEGMENTS: &[&str] = &[".ssh", ".gnupg", ".aws", ".kube", ".git"];

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct AuthorizedStoragePolicy {
    authorized_dir: Option<String>,
}

pub fn image_base_dir(app: &tauri::AppHandle) -> Result<PathBuf, ProxyError> {
    app.path()
        .app_local_data_dir()
        .map(|d| d.join(IMAGE_BASE_DIR_NAME))
        .map_err(|e| ProxyError::network(format!("无法获取应用数据目录: {e}")))
}

pub fn storage_policy_path(app: &tauri::AppHandle) -> Result<PathBuf, ProxyError> {
    app.path()
        .app_local_data_dir()
        .map(|d| d.join(STORAGE_POLICY_FILE_NAME))
        .map_err(|e| ProxyError::network(format!("无法获取应用数据目录: {e}")))
}

pub fn get_authorized_storage_dir(app: &tauri::AppHandle) -> Result<Option<PathBuf>, ProxyError> {
    let policy_path = storage_policy_path(app)?;
    load_authorized_storage_dir_from(&policy_path)
}

pub fn set_authorized_storage_dir(
    app: &tauri::AppHandle,
    candidate: Option<&str>,
) -> Result<Option<PathBuf>, ProxyError> {
    let policy_path = storage_policy_path(app)?;
    set_authorized_storage_dir_in(&policy_path, candidate)
}

pub fn resolve_storage_base_dir(
    app: &tauri::AppHandle,
    custom_storage_path: Option<&str>,
) -> Result<PathBuf, ProxyError> {
    let default_dir = image_base_dir(app)?;
    let policy_path = storage_policy_path(app)?;
    resolve_controlled_storage_dir(&default_dir, &policy_path, custom_storage_path)
}

pub fn validate_filename(filename: &str) -> Result<(), ProxyError> {
    if filename.is_empty()
        || filename.len() > MAX_FILENAME_BYTES
        || filename != filename.trim()
        || filename.starts_with('.')
        || filename.contains('\0')
        || filename.contains("..")
        || filename.contains('/')
        || filename.contains('\\')
        || filename.chars().any(|c| c.is_control())
    {
        return Err(ProxyError::bad_request("文件名格式无效。"));
    }

    let mut components = Path::new(filename).components();
    match (components.next(), components.next()) {
        (Some(Component::Normal(_)), None) => Ok(()),
        _ => Err(ProxyError::bad_request("文件名格式无效。")),
    }
}

pub fn validate_image_filename(filename: &str) -> Result<(), ProxyError> {
    validate_filename(filename)?;

    let extension = Path::new(filename)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .ok_or_else(|| {
            ProxyError::bad_request("仅支持 png、jpg、jpeg、webp、gif 图片格式文件。")
        })?;

    if !ALLOWED_IMAGE_EXTENSIONS.contains(&extension.as_str()) {
        return Err(ProxyError::bad_request(
            "仅支持 png、jpg、jpeg、webp、gif 图片格式文件。",
        ));
    }

    Ok(())
}

pub fn resolve_existing_image_path(
    app: &tauri::AppHandle,
    filename: &str,
    custom_storage_path: Option<&str>,
) -> Result<PathBuf, ProxyError> {
    let base_dir = resolve_storage_base_dir(app, custom_storage_path)?;
    resolve_existing_safe_image_path_in_dir(&base_dir, filename)
}

pub fn resolve_controlled_storage_dir(
    default_dir: &Path,
    policy_path: &Path,
    custom_storage_path: Option<&str>,
) -> Result<PathBuf, ProxyError> {
    let trimmed = custom_storage_path
        .map(str::trim)
        .filter(|path| !path.is_empty());

    let Some(raw_custom) = trimmed else {
        return Ok(default_dir.to_path_buf());
    };

    let candidate_path = parse_absolute_clean_path(raw_custom)?;
    let candidate_canonical = normalize_path_with_existing_ancestor(&candidate_path)?;
    let default_canonical = normalize_path_with_existing_ancestor(default_dir)?;

    if candidate_canonical == default_canonical {
        return Ok(candidate_canonical);
    }

    if let Some(authorized_dir) = load_authorized_storage_dir_from(policy_path)? {
        if candidate_canonical == authorized_dir {
            return Ok(authorized_dir);
        }
    }

    Err(ProxyError::security(
        "拒绝访问未授权的本地图片存储目录。请先在设置中显式授权该目录或使用默认目录。",
    ))
}

pub fn load_authorized_storage_dir_from(policy_path: &Path) -> Result<Option<PathBuf>, ProxyError> {
    if !policy_path.exists() {
        return Ok(None);
    }

    let raw = fs::read_to_string(policy_path)
        .map_err(|e| ProxyError::network(format!("无法读取本地存储策略配置: {e}")))?;
    let policy: AuthorizedStoragePolicy = serde_json::from_str(&raw)
        .map_err(|e| ProxyError::parse(format!("本地存储策略配置格式无效: {e}")))?;

    let Some(dir_str) = policy
        .authorized_dir
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return Ok(None);
    };

    let parsed = parse_absolute_clean_path(dir_str)?;
    let canonical = fs::canonicalize(&parsed).map_err(|_| {
        ProxyError::security("已授权的本地图片存储目录不可用或已被移除，请重新授权。")
    })?;
    if !canonical.is_dir() || is_forbidden_custom_storage_dir(&canonical) {
        return Err(ProxyError::security("已授权的本地图片存储目录不合法。"));
    }

    Ok(Some(canonical))
}

pub fn set_authorized_storage_dir_in(
    policy_path: &Path,
    candidate: Option<&str>,
) -> Result<Option<PathBuf>, ProxyError> {
    let trimmed = candidate.map(str::trim).filter(|value| !value.is_empty());

    let next_dir = match trimmed {
        None => None,
        Some(raw_path) => {
            let parsed = parse_absolute_clean_path(raw_path)?;
            let normalized = normalize_path_with_existing_ancestor(&parsed)?;
            if is_forbidden_custom_storage_dir(&normalized) {
                return Err(ProxyError::security(
                    "不允许将系统目录或敏感目录授权为图片存储目录。",
                ));
            }
            if !normalized.exists() {
                fs::create_dir_all(&normalized).map_err(|e| {
                    ProxyError::network(format!("无法创建授权图片存储目录: {e}"))
                })?;
            }
            let canonical = fs::canonicalize(&normalized)
                .map_err(|e| ProxyError::security(format!("无法校验授权目录路径: {e}")))?;
            if !canonical.is_dir() || is_forbidden_custom_storage_dir(&canonical) {
                return Err(ProxyError::security(
                    "不允许将非目录、系统目录或敏感目录授权为图片存储目录。",
                ));
            }
            Some(canonical)
        }
    };

    if let Some(parent) = policy_path.parent() {
        if !parent.exists() {
            fs::create_dir_all(parent)
                .map_err(|e| ProxyError::network(format!("无法创建配置目录: {e}")))?;
        }
    }

    let policy = AuthorizedStoragePolicy {
        authorized_dir: next_dir
            .as_ref()
            .map(|dir| dir.to_string_lossy().to_string()),
    };
    let serialized = serde_json::to_string_pretty(&policy)
        .map_err(|e| ProxyError::parse(format!("序列化本地存储策略失败: {e}")))?;
    fs::write(policy_path, serialized)
        .map_err(|e| ProxyError::network(format!("写入本地存储策略失败: {e}")))?;

    Ok(next_dir)
}

pub fn resolve_existing_safe_image_path_in_dir(
    base_dir: &Path,
    filename: &str,
) -> Result<PathBuf, ProxyError> {
    validate_image_filename(filename)?;

    let canonical_base = fs::canonicalize(base_dir)
        .map_err(|_| ProxyError::bad_request("Image not found."))?;
    if !canonical_base.is_dir() {
        return Err(ProxyError::security("受控存储根目录无效。"));
    }

    let candidate = canonical_base.join(filename);
    let metadata = match fs::symlink_metadata(&candidate) {
        Ok(meta) => meta,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return Err(ProxyError::bad_request("Image not found."));
        }
        Err(err) => {
            return Err(ProxyError::network(format!("无法读取图片元数据: {err}")));
        }
    };

    if metadata.file_type().is_symlink() {
        return Err(ProxyError::security("拒绝访问符号链接文件。"));
    }
    if !metadata.is_file() {
        return Err(ProxyError::bad_request("目标不是有效图片文件。"));
    }

    let canonical_target = fs::canonicalize(&candidate)
        .map_err(|e| ProxyError::security(format!("无法校验图片真实路径: {e}")))?;
    if !canonical_target.starts_with(&canonical_base)
        || canonical_target.parent() != Some(canonical_base.as_path())
    {
        return Err(ProxyError::security("文件路径超出受控存储目录。"));
    }

    Ok(canonical_target)
}

pub fn delete_safe_image_in_dir(base_dir: &Path, filename: &str) -> Result<(), ProxyError> {
    let target = resolve_existing_safe_image_path_in_dir(base_dir, filename)?;
    fs::remove_file(&target)
        .map_err(|e| ProxyError::network(format!("Failed to delete file: {e}")))
}

pub fn write_safe_image_bytes_in_dir(
    base_dir: &Path,
    filename: &str,
    bytes: &[u8],
    max_bytes: usize,
) -> Result<(PathBuf, String), ProxyError> {
    validate_image_filename(filename)?;

    if bytes.len() > max_bytes {
        return Err(ProxyError::bad_request("图片文件过大（最大 50MB）。"));
    }

    if !base_dir.exists() {
        fs::create_dir_all(base_dir)
            .map_err(|e| ProxyError::network(format!("Failed to create image directory: {e}")))?;
    }

    let canonical_base = fs::canonicalize(base_dir)
        .map_err(|e| ProxyError::security(format!("无法校验目标存储目录: {e}")))?;
    if !canonical_base.is_dir() {
        return Err(ProxyError::security("目标存储路径不是有效目录。"));
    }

    let stem = Path::new(filename)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let extension = Path::new(filename)
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();

    for counter in 0u32..10_000 {
        let candidate_name = if counter == 0 {
            filename.to_string()
        } else {
            format!("{stem}-{counter}{extension}")
        };
        validate_image_filename(&candidate_name)?;

        let candidate_path = canonical_base.join(&candidate_name);
        if candidate_path.parent() != Some(canonical_base.as_path()) {
            return Err(ProxyError::security("文件路径超出受控存储目录。"));
        }

        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate_path)
        {
            Ok(mut file) => {
                file.write_all(bytes)
                    .map_err(|e| ProxyError::network(format!("Failed to save image: {e}")))?;
                let canonical_target = fs::canonicalize(&candidate_path).map_err(|e| {
                    ProxyError::security(format!("无法校验已保存图片路径: {e}"))
                })?;
                if !canonical_target.starts_with(&canonical_base) {
                    let _ = fs::remove_file(&candidate_path);
                    return Err(ProxyError::security("文件路径超出受控存储目录。"));
                }
                return Ok((canonical_target, candidate_name));
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => {
                return Err(ProxyError::network(format!("Failed to save image: {err}")));
            }
        }
    }

    Err(ProxyError::network(
        "无法为图片生成不冲突的安全文件名，请重命名后重试。",
    ))
}

fn parse_absolute_clean_path(raw: &str) -> Result<PathBuf, ProxyError> {
    if raw.contains('\0') {
        return Err(ProxyError::bad_request("图片存储路径格式无效。"));
    }
    let path = PathBuf::from(raw);
    if !path.is_absolute() {
        return Err(ProxyError::bad_request("图片存储路径必须是绝对路径。"));
    }
    if path
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return Err(ProxyError::security("图片存储路径不允许包含上级目录跳转。"));
    }
    Ok(path)
}

fn normalize_path_with_existing_ancestor(path: &Path) -> Result<PathBuf, ProxyError> {
    if path.exists() {
        return fs::canonicalize(path)
            .map_err(|e| ProxyError::security(format!("无法解析目录路径: {e}")));
    }

    let mut suffix = Vec::new();
    let mut current = path;
    while !current.exists() {
        let Some(name) = current.file_name() else {
            return Err(ProxyError::security("目标存储路径不存在有效的上级目录。"));
        };
        suffix.push(name.to_os_string());
        let Some(parent) = current.parent() else {
            return Err(ProxyError::security("目标存储路径不存在有效的上级目录。"));
        };
        current = parent;
    }

    let mut resolved = fs::canonicalize(current)
        .map_err(|e| ProxyError::security(format!("无法解析上级目录路径: {e}")))?;
    if !resolved.is_dir() {
        return Err(ProxyError::security("目标存储路径的上级不是目录。"));
    }
    for segment in suffix.into_iter().rev() {
        resolved.push(segment);
    }
    Ok(resolved)
}

fn is_forbidden_custom_storage_dir(path: &Path) -> bool {
    let normal_count = path
        .components()
        .filter(|component| matches!(component, Component::Normal(_)))
        .count();
    if normal_count == 0 {
        return true;
    }

    if let Some(home) = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
    {
        let canonical_home = fs::canonicalize(&home).unwrap_or(home);
        if path == canonical_home {
            return true;
        }
    }

    for component in path.components() {
        if let Component::Normal(segment) = component {
            let lower = segment.to_string_lossy().to_ascii_lowercase();
            if SENSITIVE_DIR_SEGMENTS.contains(&lower.as_str()) {
                return true;
            }
        }
    }

    #[cfg(unix)]
    {
        const FORBIDDEN_UNIX_PREFIXES: &[&str] = &[
            "/etc",
            "/private/etc",
            "/bin",
            "/sbin",
            "/usr",
            "/proc",
            "/sys",
            "/dev",
            "/boot",
            "/root",
            "/System",
            "/Library",
        ];
        for prefix in FORBIDDEN_UNIX_PREFIXES {
            if path.starts_with(prefix) {
                return true;
            }
        }
    }

    #[cfg(windows)]
    {
        let lower = path.to_string_lossy().to_ascii_lowercase();
        const FORBIDDEN_WIN_CONTAINS: &[&str] = &[
            "\\windows",
            "\\program files",
            "\\program files (x86)",
            "\\programdata",
        ];
        for forbidden in FORBIDDEN_WIN_CONTAINS {
            if lower.ends_with(forbidden) || lower.contains(&format!("{forbidden}\\")) {
                return true;
            }
        }
    }

    false
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::{
        delete_safe_image_in_dir, resolve_controlled_storage_dir,
        resolve_existing_safe_image_path_in_dir, set_authorized_storage_dir_in, validate_filename,
        validate_image_filename, write_safe_image_bytes_in_dir, MAX_SAVE_IMAGE_BYTES,
    };
    use crate::proxy::error::ProxyError;

    #[test]
    fn rejects_empty_filename() {
        assert!(validate_filename("").is_err());
    }

    #[test]
    fn rejects_directory_traversal() {
        assert!(validate_filename("../etc/passwd").is_err());
        assert!(validate_filename("..\\windows\\system32").is_err());
        assert!(validate_filename("..").is_err());
        assert!(validate_filename(".hidden.png").is_err());
    }

    #[test]
    fn rejects_path_separator() {
        assert!(validate_filename("foo/bar.png").is_err());
        assert!(validate_filename("foo\\bar.png").is_err());
    }

    #[test]
    fn rejects_null_byte_and_control_chars() {
        assert!(validate_filename("foo\0bar.png").is_err());
        assert!(validate_filename("foo\nbar.png").is_err());
    }

    #[test]
    fn allows_valid_image_extensions_and_rejects_dangerous_extensions() {
        for ok_name in [
            "1234567890-0.png",
            "photo.JPG",
            "photo.jpeg",
            "my-image.webp",
            "anim.gif",
        ] {
            assert!(
                validate_image_filename(ok_name).is_ok(),
                "expected allowed image filename: {ok_name}"
            );
        }

        for bad_name in [
            "payload.html",
            "vector.svg",
            "run.sh",
            "dropper.exe",
            "script.bat",
            "index.js",
            "noextension",
            "../evil.png",
        ] {
            assert!(
                validate_image_filename(bad_name).is_err(),
                "expected dangerous filename to be rejected: {bad_name}"
            );
        }
    }

    #[test]
    fn rejects_arbitrary_unauthorized_custom_storage_path() {
        let root = TempDir::new().unwrap();
        let default_dir = root.path().join("generated-images");
        let policy_path = root.path().join("image-storage-policy.json");
        let attacker_dir = root.path().join("arbitrary-dir");
        std::fs::create_dir_all(&default_dir).unwrap();
        std::fs::create_dir_all(&attacker_dir).unwrap();

        // Default (None / blank) resolves to default_dir
        assert_eq!(
            resolve_controlled_storage_dir(&default_dir, &policy_path, None).unwrap(),
            default_dir
        );
        assert_eq!(
            resolve_controlled_storage_dir(&default_dir, &policy_path, Some("   ")).unwrap(),
            default_dir
        );

        // Unauthorized absolute path MUST be rejected
        let err = resolve_controlled_storage_dir(
            &default_dir,
            &policy_path,
            attacker_dir.to_str(),
        )
        .unwrap_err();
        assert!(matches!(err, ProxyError::Security { .. }));

        // Relative path MUST be rejected
        assert!(resolve_controlled_storage_dir(
            &default_dir,
            &policy_path,
            Some("generated-images")
        )
        .is_err());
    }

    #[test]
    fn allows_explicitly_authorized_custom_storage_dir_and_revokes_when_cleared() {
        let root = TempDir::new().unwrap();
        let default_dir = root.path().join("generated-images");
        let policy_path = root.path().join("image-storage-policy.json");
        let custom_dir = root.path().join("user-authorized-images");
        std::fs::create_dir_all(&default_dir).unwrap();
        std::fs::create_dir_all(&custom_dir).unwrap();

        let saved = set_authorized_storage_dir_in(&policy_path, custom_dir.to_str())
            .unwrap()
            .unwrap();
        let canonical_custom = std::fs::canonicalize(&custom_dir).unwrap();
        assert_eq!(saved, canonical_custom);

        let resolved =
            resolve_controlled_storage_dir(&default_dir, &policy_path, custom_dir.to_str())
                .unwrap();
        assert_eq!(resolved, canonical_custom);

        // Clearing authorization revokes access immediately
        assert!(set_authorized_storage_dir_in(&policy_path, None)
            .unwrap()
            .is_none());
        let revoked = resolve_controlled_storage_dir(
            &default_dir,
            &policy_path,
            custom_dir.to_str(),
        )
        .unwrap_err();
        assert!(matches!(revoked, ProxyError::Security { .. }));
    }

    #[test]
    fn rejects_sensitive_system_directories_from_authorization() {
        let root = TempDir::new().unwrap();
        let policy_path = root.path().join("image-storage-policy.json");
        let ssh_dir = root.path().join(".ssh");
        std::fs::create_dir_all(&ssh_dir).unwrap();

        assert!(set_authorized_storage_dir_in(&policy_path, ssh_dir.to_str()).is_err());

        #[cfg(unix)]
        {
            assert!(set_authorized_storage_dir_in(&policy_path, Some("/")).is_err());
            assert!(set_authorized_storage_dir_in(&policy_path, Some("/etc")).is_err());
        }
    }

    #[cfg(unix)]
    #[test]
    fn blocks_symlink_escape_on_read_delete_and_write() {
        use std::os::unix::fs::symlink;

        let root = TempDir::new().unwrap();
        let controlled_dir = root.path().join("generated-images");
        let outside_dir = root.path().join("outside");
        std::fs::create_dir_all(&controlled_dir).unwrap();
        std::fs::create_dir_all(&outside_dir).unwrap();

        let secret_file = outside_dir.join("secret.png");
        std::fs::write(&secret_file, b"TOP_SECRET").unwrap();

        let escape_link = controlled_dir.join("escape.png");
        symlink(&secret_file, &escape_link).unwrap();

        // Reading symlink pointing outside controlled dir MUST be rejected
        let read_err = resolve_existing_safe_image_path_in_dir(&controlled_dir, "escape.png")
            .unwrap_err();
        assert!(matches!(read_err, ProxyError::Security { .. }));

        // Deleting symlink pointing outside controlled dir MUST be rejected
        let del_err = delete_safe_image_in_dir(&controlled_dir, "escape.png").unwrap_err();
        assert!(matches!(del_err, ProxyError::Security { .. }));
        assert!(secret_file.exists());

        // Writing with same name as symlink MUST NOT overwrite outside secret_file
        let (written_path, saved_name) = write_safe_image_bytes_in_dir(
            &controlled_dir,
            "escape.png",
            b"SAFE_NEW_IMAGE",
            MAX_SAVE_IMAGE_BYTES,
        )
        .unwrap();
        assert_eq!(saved_name, "escape-1.png");
        assert!(written_path.starts_with(std::fs::canonicalize(&controlled_dir).unwrap()));
        assert_eq!(std::fs::read(&secret_file).unwrap(), b"TOP_SECRET");
    }

    #[test]
    fn write_read_delete_happy_path_inside_controlled_dir() {
        let root = TempDir::new().unwrap();
        let controlled_dir = root.path().join("generated-images");

        let (saved_path, saved_name) = write_safe_image_bytes_in_dir(
            &controlled_dir,
            "sample.png",
            b"PNG_BYTES",
            MAX_SAVE_IMAGE_BYTES,
        )
        .unwrap();
        assert_eq!(saved_name, "sample.png");
        assert_eq!(std::fs::read(&saved_path).unwrap(), b"PNG_BYTES");

        let resolved = resolve_existing_safe_image_path_in_dir(&controlled_dir, "sample.png")
            .unwrap();
        assert_eq!(resolved, saved_path);

        delete_safe_image_in_dir(&controlled_dir, "sample.png").unwrap();
        assert!(!saved_path.exists());
    }
}
