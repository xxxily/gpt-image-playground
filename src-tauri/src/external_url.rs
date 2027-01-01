use url::Url;

const MAX_EXTERNAL_URL_BYTES: usize = 8192;

pub fn validate_external_url(raw: &str) -> Result<Url, String> {
    if raw.is_empty()
        || raw.len() > MAX_EXTERNAL_URL_BYTES
        || raw != raw.trim()
        || raw.chars().any(|ch| ch.is_control() || ch.is_whitespace())
    {
        return Err("open_external_url_invalid_url".to_string());
    }

    let parsed = Url::parse(raw).map_err(|_| "open_external_url_invalid_url".to_string())?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err("open_external_url_disallowed_scheme".to_string()),
    }

    if parsed.host_str().unwrap_or_default().is_empty() {
        return Err("open_external_url_missing_host".to_string());
    }

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("open_external_url_credentials_disallowed".to_string());
    }

    Ok(parsed)
}

fn launch_external_url(url: &Url) -> Result<(), String> {
    let target = url.as_str();

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(target)
            .spawn()
            .map_err(|error| format!("open_external_url_launch_failed: {error}"))?;
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", target])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|error| format!("open_external_url_launch_failed: {error}"))?;
        Ok(())
    }

    #[cfg(all(
        unix,
        not(target_os = "macos"),
        not(target_os = "android"),
        not(target_os = "ios")
    ))]
    {
        std::process::Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map_err(|error| format!("open_external_url_launch_failed: {error}"))?;
        Ok(())
    }

    #[cfg(target_os = "android")]
    {
        launch_external_url_android(target)
    }

    #[cfg(not(any(
        target_os = "macos",
        target_os = "windows",
        target_os = "android",
        all(unix, not(target_os = "macos"), not(target_os = "android"), not(target_os = "ios"))
    )))]
    {
        let _ = target;
        Err("open_external_url_unsupported_platform".to_string())
    }
}

#[cfg(target_os = "android")]
fn launch_external_url_android(target: &str) -> Result<(), String> {
    use jni::objects::{JObject, JValue};
    use jni::JavaVM;

    let ctx = ndk_context::android_context();
    let vm_ptr = ctx.vm();
    let context_ptr = ctx.context();
    if vm_ptr.is_null() || context_ptr.is_null() {
        return Err("open_external_url_android_context_unavailable".to_string());
    }

    let vm = unsafe { JavaVM::from_raw(vm_ptr.cast()) }
        .map_err(|error| format!("open_external_url_android_vm_failed: {error}"))?;
    let mut env = vm
        .attach_current_thread()
        .map_err(|error| format!("open_external_url_android_attach_failed: {error}"))?;

    let j_url = env
        .new_string(target)
        .map_err(|error| format!("open_external_url_android_string_failed: {error}"))?;
    let uri = env
        .call_static_method(
            "android/net/Uri",
            "parse",
            "(Ljava/lang/String;)Landroid/net/Uri;",
            &[JValue::Object(&j_url)],
        )
        .and_then(|value| value.l())
        .map_err(|error| format!("open_external_url_android_uri_failed: {error}"))?;

    let action_view = env
        .new_string("android.intent.action.VIEW")
        .map_err(|error| format!("open_external_url_android_action_failed: {error}"))?;
    let intent = env
        .new_object(
            "android/content/Intent",
            "(Ljava/lang/String;Landroid/net/Uri;)V",
            &[JValue::Object(&action_view), JValue::Object(&uri)],
        )
        .map_err(|error| format!("open_external_url_android_intent_failed: {error}"))?;

    const FLAG_ACTIVITY_NEW_TASK: i32 = 0x1000_0000;
    let _ = env
        .call_method(
            &intent,
            "addFlags",
            "(I)Landroid/content/Intent;",
            &[JValue::Int(FLAG_ACTIVITY_NEW_TASK)],
        )
        .map_err(|error| format!("open_external_url_android_flags_failed: {error}"))?;

    let context = unsafe { JObject::from_raw(context_ptr.cast()) };
    let result = env
        .call_method(
            &context,
            "startActivity",
            "(Landroid/content/Intent;)V",
            &[JValue::Object(&intent)],
        )
        .map(|_| ())
        .map_err(|error| format!("open_external_url_android_start_failed: {error}"));
    // Avoid dropping the borrowed global Android context reference.
    let _ = context.into_raw();
    result
}

#[tauri::command]
pub async fn open_external_url(url: String) -> Result<(), String> {
    let parsed = validate_external_url(&url)?;
    tauri::async_runtime::spawn_blocking(move || launch_external_url(&parsed))
        .await
        .map_err(|error| format!("open_external_url_join_failed: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::{validate_external_url, MAX_EXTERNAL_URL_BYTES};

    #[test]
    fn allows_valid_http_and_https_urls() {
        let https = validate_external_url("https://github.com/xxxily/gpt-image-playground?tab=readme#top")
            .unwrap();
        assert_eq!(https.scheme(), "https");

        let http = validate_external_url("http://example.com:8080/docs").unwrap();
        assert_eq!(http.scheme(), "http");
    }

    #[test]
    fn rejects_non_http_schemes_and_malformed_inputs() {
        let disallowed = [
            "",
            "   ",
            "file:///etc/passwd",
            "file://C:/Windows/win.ini",
            "javascript:alert(1)",
            "data:text/html,<script>alert(1)</script>",
            "vbscript:msgbox(1)",
            "smb://192.168.1.1/share",
            "ftp://example.com/file.zip",
            "mailto:test@example.com",
            "tel:+1234567890",
            "tauri://localhost/index.html",
            "ms-msdt:/id",
            "https://example.com/has space",
            "https://example.com/has\nnewline",
            "https://example.com/has\0null",
            " https://example.com/leading-space",
            "https://user:pass@example.com/",
            "https://",
        ];

        for raw in disallowed {
            assert!(
                validate_external_url(raw).is_err(),
                "expected external URL to be rejected: {raw:?}"
            );
        }

        let oversized = format!("https://example.com/{}", "a".repeat(MAX_EXTERNAL_URL_BYTES));
        assert!(validate_external_url(&oversized).is_err());
    }
}
