use std::collections::HashMap;
use std::sync::OnceLock;

use serde::Deserialize;

const RAW_MODEL_SPECS_JSON: &str = include_str!("../../../shared/model-specs.json");

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelSpecsDocument {
    #[allow(dead_code)]
    pub schema_version: u32,
    #[allow(dead_code)]
    pub updated_at: String,
    #[serde(default)]
    pub defaults: HashMap<String, String>,
    #[serde(default)]
    pub provider_defaults: HashMap<String, HashMap<String, String>>,
    pub gemini_size_mappings: GeminiSizeMappings,
    pub models: Vec<ModelSpec>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeminiSizeMappings {
    #[allow(dead_code)]
    pub tiers: Vec<String>,
    pub rows: Vec<GeminiSizeRow>,
    #[serde(default)]
    pub legacy_mappings: Vec<GeminiLegacySizeMapping>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeminiSizeRow {
    pub aspect_ratio: String,
    pub sizes: HashMap<String, String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeminiLegacySizeMapping {
    pub size: String,
    pub aspect_ratio: String,
    pub image_size: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelSpec {
    pub id: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[allow(dead_code)]
    pub family: String,
    #[allow(dead_code)]
    pub vendor: String,
    #[allow(dead_code)]
    pub native_protocol: String,
    #[allow(dead_code)]
    pub label: String,
    #[allow(dead_code)]
    pub tier: String,
    #[serde(default)]
    #[allow(dead_code)]
    pub tasks: Vec<String>,
    #[serde(default)]
    pub image: Option<ImageModelSpec>,
    #[serde(default)]
    #[allow(dead_code)]
    pub text: Option<TextModelSpec>,
    #[serde(default)]
    pub video: Option<VideoModelSpec>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageModelSpec {
    pub streaming: bool,
    #[serde(default)]
    #[allow(dead_code)]
    pub partial_images_max: Option<u8>,
    #[allow(dead_code)]
    pub editing: bool,
    pub mask_mode: String,
    #[serde(default)]
    #[allow(dead_code)]
    pub quality_options: Option<Vec<String>>,
    #[serde(default)]
    #[allow(dead_code)]
    pub default_quality: Option<String>,
    #[serde(default)]
    pub complexity_options: Option<Vec<String>>,
    #[serde(default)]
    #[allow(dead_code)]
    pub default_complexity: Option<String>,
    #[allow(dead_code)]
    pub output_formats: Vec<String>,
    #[serde(default)]
    #[allow(dead_code)]
    pub ui_output_formats: Vec<String>,
    pub default_output_format: String,
    #[serde(default)]
    pub non_streaming_output_formats: Vec<String>,
    pub supports_background: bool,
    #[serde(default)]
    #[allow(dead_code)]
    pub background_options: Option<Vec<String>>,
    #[serde(default)]
    pub transparent_compatible_formats: Option<Vec<String>>,
    #[serde(default)]
    pub transparent_requires_format: Option<String>,
    #[allow(dead_code)]
    pub compression: bool,
    #[allow(dead_code)]
    pub moderation: bool,
    pub max_output_count: u32,
    pub reference_limits: ImageReferenceLimits,
    #[serde(default)]
    pub provider_extensions: Option<ImageProviderExtensions>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageReferenceLimits {
    pub max_count: usize,
    #[serde(default)]
    pub combined_output_limit: Option<usize>,
    pub max_file_bytes: usize,
    #[serde(default)]
    pub max_total_bytes: Option<usize>,
    pub allowed_mime_types: Vec<String>,
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ImageProviderExtensions {
    #[serde(default)]
    #[allow(dead_code)]
    pub gemini_image_config_field: Option<String>,
    #[serde(default)]
    pub gemini_thinking_levels: Vec<String>,
    #[serde(default)]
    pub gemini_google_search: bool,
    #[serde(default)]
    pub gemini_tasks: Vec<String>,
    #[serde(default)]
    #[allow(dead_code)]
    pub gemini_require_global_location_on_vertex: bool,
    #[serde(default)]
    pub forbidden_params: Vec<String>,
    #[serde(default)]
    #[allow(dead_code)]
    pub seedream_edit_mode: Option<String>,
    #[serde(default)]
    pub seedream_sequential_generation: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct TextModelSpec {
    pub streaming: bool,
    pub structured_output: bool,
    #[serde(default)]
    pub max_input_images: Option<usize>,
    #[serde(default)]
    pub max_image_bytes: Option<usize>,
    pub default_max_output_tokens: u32,
    #[serde(default)]
    pub reasoning_effort_options: Vec<String>,
    #[serde(default)]
    pub thinking_format: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoModelSpec {
    #[serde(default)]
    #[allow(dead_code)]
    pub resolutions: Vec<String>,
    #[serde(default)]
    #[allow(dead_code)]
    pub default_resolution: Option<String>,
    #[serde(default)]
    pub submit_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GeminiImageConfig {
    pub aspect_ratio: String,
    pub image_size: String,
}

pub struct ModelSpecsCatalog {
    pub document: ModelSpecsDocument,
    by_key: HashMap<String, usize>,
    gemini_sizes: HashMap<String, GeminiImageConfig>,
}

static CATALOG: OnceLock<ModelSpecsCatalog> = OnceLock::new();

pub fn catalog() -> &'static ModelSpecsCatalog {
    CATALOG.get_or_init(|| {
        let document: ModelSpecsDocument = serde_json::from_str(RAW_MODEL_SPECS_JSON)
            .expect("shared/model-specs.json must be valid ModelSpecsDocument JSON");

        let mut by_key = HashMap::new();
        for (idx, model) in document.models.iter().enumerate() {
            by_key.insert(model.id.to_ascii_lowercase(), idx);
            for alias in &model.aliases {
                by_key.insert(alias.to_ascii_lowercase(), idx);
            }
        }

        let mut gemini_sizes = HashMap::new();
        for row in &document.gemini_size_mappings.rows {
            for (tier, size) in &row.sizes {
                gemini_sizes.insert(
                    size.to_ascii_lowercase(),
                    GeminiImageConfig {
                        aspect_ratio: row.aspect_ratio.clone(),
                        image_size: tier.clone(),
                    },
                );
            }
        }
        for legacy in &document.gemini_size_mappings.legacy_mappings {
            gemini_sizes
                .entry(legacy.size.to_ascii_lowercase())
                .or_insert_with(|| GeminiImageConfig {
                    aspect_ratio: legacy.aspect_ratio.clone(),
                    image_size: legacy.image_size.clone(),
                });
        }

        ModelSpecsCatalog {
            document,
            by_key,
            gemini_sizes,
        }
    })
}

fn strip_vendor_namespace(raw_model_id: &str) -> &str {
    let trimmed = raw_model_id.trim();
    if let Some(idx) = trimmed.rfind('/') {
        if idx > 0 && idx + 1 < trimmed.len() {
            return trimmed[idx + 1..].trim();
        }
    }
    trimmed
}

fn normalize_vendor_alias(vendor: &str) -> Option<&'static str> {
    match vendor.trim().to_ascii_lowercase().as_str() {
        "openai" | "openai-compatible" => Some("openai"),
        "google" | "google-gemini" | "gemini" => Some("google"),
        "volcengine" | "volcengine-ark" | "seedream" | "bytedance" | "byteplus" => {
            Some("volcengine")
        }
        "sensenova" => Some("sensenova"),
        "anthropic" | "anthropic-compatible" => Some("anthropic"),
        "aliyun" | "aliyun-dashscope" | "dashscope" | "alibaba" => Some("aliyun"),
        "xai" => Some("xai"),
        _ => None,
    }
}

pub fn resolve_model_spec(model_id: &str) -> Option<&'static ModelSpec> {
    let trimmed = model_id.trim();
    if trimmed.is_empty() {
        return None;
    }

    let cat = catalog();
    if let Some(&idx) = cat.by_key.get(&trimmed.to_ascii_lowercase()) {
        return cat.document.models.get(idx);
    }

    let stripped = strip_vendor_namespace(trimmed);
    if stripped != trimmed {
        if let Some(&idx) = cat.by_key.get(&stripped.to_ascii_lowercase()) {
            return cat.document.models.get(idx);
        }
    }

    None
}

#[allow(dead_code)]
pub fn default_model_id_for_task(task: &str) -> Option<&'static str> {
    catalog().document.defaults.get(task).map(String::as_str)
}

pub fn default_model_id_for_vendor_task(vendor: &str, task: &str) -> Option<&'static str> {
    let normalized_vendor = normalize_vendor_alias(vendor)?;
    catalog()
        .document
        .provider_defaults
        .get(normalized_vendor)
        .and_then(|tasks| tasks.get(task))
        .map(String::as_str)
}

pub fn resolve_gemini_image_config(size: &str) -> Option<GeminiImageConfig> {
    let trimmed = size.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("auto") {
        return None;
    }
    catalog()
        .gemini_sizes
        .get(&trimmed.to_ascii_lowercase())
        .cloned()
}

pub fn image_spec(model_id: &str) -> Option<&'static ImageModelSpec> {
    resolve_model_spec(model_id).and_then(|spec| spec.image.as_ref())
}

pub fn image_reference_max_count(model_id: &str, output_count: u32, fallback: usize) -> usize {
    let Some(img) = image_spec(model_id) else {
        return fallback;
    };
    let limits = &img.reference_limits;
    if let Some(combined_limit) = limits.combined_output_limit {
        let clamped_n = output_count.clamp(1, combined_limit as u32) as usize;
        return combined_limit.saturating_sub(clamped_n).min(limits.max_count);
    }
    limits.max_count
}

pub fn image_reference_combined_limit(model_id: &str) -> Option<usize> {
    image_spec(model_id).and_then(|img| img.reference_limits.combined_output_limit)
}

pub fn image_reference_max_file_bytes(model_id: &str, fallback: usize) -> usize {
    image_spec(model_id)
        .map(|img| img.reference_limits.max_file_bytes)
        .unwrap_or(fallback)
}

pub fn image_reference_max_total_bytes(model_id: &str) -> Option<usize> {
    image_spec(model_id).and_then(|img| img.reference_limits.max_total_bytes)
}

pub fn image_reference_allowed_mime_types(model_id: &str) -> Option<&'static [String]> {
    image_spec(model_id).map(|img| img.reference_limits.allowed_mime_types.as_slice())
}

pub fn image_max_output_count(model_id: &str, fallback: u32) -> u32 {
    image_spec(model_id)
        .map(|img| img.max_output_count)
        .unwrap_or(fallback)
}

pub fn image_default_output_format(model_id: &str, fallback: &'static str) -> &'static str {
    image_spec(model_id)
        .map(|img| img.default_output_format.as_str())
        .unwrap_or(fallback)
}

pub fn image_supports_mask(model_id: &str) -> bool {
    image_spec(model_id)
        .map(|img| img.mask_mode != "none")
        .unwrap_or(false)
}

pub fn image_supports_background(model_id: &str) -> bool {
    image_spec(model_id)
        .map(|img| img.supports_background)
        .unwrap_or(false)
}

pub fn image_transparent_requires_format(model_id: &str) -> Option<&'static str> {
    image_spec(model_id).and_then(|img| img.transparent_requires_format.as_deref())
}

pub fn image_transparent_compatible_formats(model_id: &str) -> Option<&'static [String]> {
    image_spec(model_id).and_then(|img| img.transparent_compatible_formats.as_deref())
}

pub fn image_non_streaming_output_formats(model_id: &str) -> &'static [String] {
    image_spec(model_id)
        .map(|img| img.non_streaming_output_formats.as_slice())
        .unwrap_or(&[])
}

pub fn image_supports_streaming(model_id: &str) -> bool {
    image_spec(model_id).map(|img| img.streaming).unwrap_or(true)
}

pub fn image_supports_complexity(model_id: &str) -> bool {
    image_spec(model_id)
        .and_then(|img| img.complexity_options.as_ref())
        .is_some_and(|opts| !opts.is_empty())
}

pub fn seedream_allows_sequential_generation(model_id: &str) -> bool {
    image_spec(model_id)
        .and_then(|img| img.provider_extensions.as_ref())
        .and_then(|ext| ext.seedream_sequential_generation)
        .unwrap_or(false)
}

pub fn gemini_forbidden_params(model_id: &str) -> &'static [String] {
    image_spec(model_id)
        .and_then(|img| img.provider_extensions.as_ref())
        .map(|ext| ext.forbidden_params.as_slice())
        .unwrap_or(&[])
}

pub fn gemini_thinking_levels(model_id: &str) -> &'static [String] {
    image_spec(model_id)
        .and_then(|img| img.provider_extensions.as_ref())
        .map(|ext| ext.gemini_thinking_levels.as_slice())
        .unwrap_or(&[])
}

pub fn gemini_supports_google_search(model_id: &str) -> bool {
    image_spec(model_id)
        .and_then(|img| img.provider_extensions.as_ref())
        .map(|ext| ext.gemini_google_search)
        .unwrap_or(false)
}

pub fn gemini_tasks(model_id: &str) -> &'static [String] {
    image_spec(model_id)
        .and_then(|img| img.provider_extensions.as_ref())
        .map(|ext| ext.gemini_tasks.as_slice())
        .unwrap_or(&[])
}

pub fn video_submit_path(model_id: &str) -> Option<&'static str> {
    resolve_model_spec(model_id)
        .and_then(|spec| spec.video.as_ref())
        .and_then(|video| video.submit_path.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_shared_model_specs_json_and_resolves_defaults() {
        let cat = catalog();
        assert_eq!(cat.document.schema_version, 1);
        assert!(cat.document.models.len() >= 20);

        assert_eq!(
            default_model_id_for_task("image.generate"),
            Some("gpt-image-2.6-sunburst")
        );
        assert_eq!(
            default_model_id_for_vendor_task("google", "image.generate"),
            Some("gemini-nano-banana-3")
        );
        assert_eq!(
            default_model_id_for_vendor_task("volcengine-ark", "image.generate"),
            Some("doubao-seedream-5-5-261028")
        );
        assert_eq!(
            default_model_id_for_vendor_task("aliyun", "video.generate"),
            Some("wan3.0-video")
        );
        assert_eq!(
            default_model_id_for_vendor_task("google-gemini", "vision.text"),
            Some("gemini-4-neon")
        );
    }

    #[test]
    fn resolves_aliases_and_strips_vendor_namespace_prefix() {
        let seedream_alias = resolve_model_spec("doubao-seedream-5-5").unwrap();
        assert_eq!(seedream_alias.id, "doubao-seedream-5-5-261028");

        let dola_alias = resolve_model_spec("volcengine/dola-seedream-5-5-261028").unwrap();
        assert_eq!(dola_alias.id, "doubao-seedream-5-5-261028");

        let prefixed_openai = resolve_model_spec("openai/gpt-image-2.6-sunburst").unwrap();
        assert_eq!(prefixed_openai.id, "gpt-image-2.6-sunburst");

        let gpt56_alias = resolve_model_spec("gpt-5.6").unwrap();
        assert_eq!(gpt56_alias.id, "gpt-5.6-sol");
    }

    #[test]
    fn enforces_protocol_constraints_from_single_source_of_truth() {
        // OpenAI GPT Image 2.6
        assert_eq!(image_reference_max_count("gpt-image-2.6-sunburst", 1, 10), 16);
        assert!(image_supports_background("gpt-image-2.6-sunburst"));
        assert!(image_supports_complexity("gpt-image-2.6-sunburst"));
        assert!(image_non_streaming_output_formats("gpt-image-2.6-sunburst")
            .iter()
            .any(|f| f == "svg"));

        // Google Nano Banana 3
        assert!(image_supports_mask("gemini-nano-banana-3"));
        assert!(!image_supports_mask("gemini-3.1-flash-image-preview"));
        assert!(gemini_supports_google_search("gemini-nano-banana-3"));
        assert!(gemini_forbidden_params("gemini-nano-banana-3")
            .iter()
            .any(|p| p == "temperature"));
        assert_eq!(
            resolve_gemini_image_config("8192x8192"),
            Some(GeminiImageConfig {
                aspect_ratio: "1:1".to_string(),
                image_size: "8K".to_string(),
            })
        );

        // Volcengine Seedream 5.5 vs 5.0 Lite
        assert!(!seedream_allows_sequential_generation(
            "doubao-seedream-5-5-261028"
        ));
        assert!(!seedream_allows_sequential_generation("doubao-seedream-5-5"));
        assert_eq!(
            image_reference_max_count("doubao-seedream-5-5-261028", 1, 14),
            10
        );
        assert_eq!(
            image_transparent_requires_format("doubao-seedream-5-5-261028"),
            Some("png")
        );
        assert!(seedream_allows_sequential_generation(
            "doubao-seedream-5.0-lite"
        ));
        assert_eq!(
            image_reference_max_count("doubao-seedream-5.0-lite", 4, 14),
            11
        );

        // DashScope Wan 3.0
        assert_eq!(
            video_submit_path("wan3.0-video"),
            Some("/api/v1/services/aigc/video-generation/video-synthesis")
        );
    }
}
