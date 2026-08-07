import { formatApiError } from '@/lib/api-error';
import {
    BYTES_PER_MEGABYTE,
    formatImageReferenceValidationIssue,
    getImageReferenceConstraints,
    getReferenceImageMimeType,
    validateImageReferenceFiles
} from '@/lib/image-reference-limits';
import { isImageModelId } from '@/lib/model-registry';
import { normalizeOpenAICompatibleBaseUrl } from '@/lib/provider-config';
import { mergeRequestParams, parseProviderOptionsJson } from '@/lib/provider-options';
import { AccountGatewayError } from '@/lib/server/account-errors';
import { getAccountDefaultTokenCredential, type AccountSessionContext } from '@/lib/server/account-session';
import OpenAI from 'openai';

export const ACCOUNT_IMAGE_REQUEST_MAX_BYTES = 120 * BYTES_PER_MEGABYTE;
const ACCOUNT_IMAGE_RESPONSE_MAX_BYTES = 120 * BYTES_PER_MEGABYTE;
const ACCOUNT_IMAGE_PROVIDER_TIMEOUT_MS = 5 * 60 * 1000;
const ACCOUNT_IMAGE_URL_MAX_LENGTH = 8192;

type AccountImage = {
    filename: string;
    b64_json?: string;
    path?: string;
    output_format: 'png' | 'jpeg' | 'webp';
};

export type AccountImageResponse = {
    images: AccountImage[];
    usage?: OpenAI.Images.ImagesResponse['usage'];
};

function formText(formData: FormData, key: string): string {
    const value = formData.get(key);
    return typeof value === 'string' ? value.trim() : '';
}

function outputFormat(value: string): 'png' | 'jpeg' | 'webp' {
    if (value === 'jpeg' || value === 'webp') return value;
    return 'png';
}

function boundedInteger(value: string, fallback: number, min: number, max: number): number {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
}

function normalizedAccountImageUrl(value: string): string | null {
    if (!value || value.length > ACCOUNT_IMAGE_URL_MAX_LENGTH) return null;
    try {
        const url = new URL(value);
        if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
        return url.toString();
    } catch {
        return null;
    }
}

function accountImages(data: OpenAI.Images.Image[], format: AccountImage['output_format']): AccountImage[] {
    const timestamp = Date.now();
    return data.reduce<AccountImage[]>((images, image, index) => {
        const filename = `${timestamp}-${index}.${format}`;
        if (image.b64_json) images.push({ filename, b64_json: image.b64_json, output_format: format });
        else if (image.url) {
            const path = normalizedAccountImageUrl(image.url);
            if (path) images.push({ filename, path, output_format: format });
        }
        return images;
    }, []);
}

async function boundedAccountProviderFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const response = await fetch(input, init);
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (Number.isFinite(declaredLength) && declaredLength > ACCOUNT_IMAGE_RESPONSE_MAX_BYTES) {
        await response.body?.cancel().catch(() => undefined);
        throw new AccountGatewayError('上游图片响应超过大小限制。', 413, 'invalid_request', false);
    }
    if (!response.body) return response;

    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > ACCOUNT_IMAGE_RESPONSE_MAX_BYTES) {
            await reader.cancel().catch(() => undefined);
            throw new AccountGatewayError('上游图片响应超过大小限制。', 413, 'invalid_request', false);
        }
        chunks.push(Buffer.from(value));
    }

    const headers = new Headers(response.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    headers.delete('transfer-encoding');
    headers.set('content-length', String(totalBytes));

    return new Response(Buffer.concat(chunks, totalBytes), {
        status: response.status,
        statusText: response.statusText,
        headers
    });
}

export async function parseAccountImageFormData(
    request: Request,
    maximumBytes = ACCOUNT_IMAGE_REQUEST_MAX_BYTES
): Promise<FormData> {
    const contentType = request.headers.get('content-type') || '';
    if (!/^multipart\/form-data(?:;|$)/iu.test(contentType)) {
        throw new AccountGatewayError('图片请求必须使用 multipart/form-data。', 400, 'invalid_request', false);
    }
    const declaredLength = Number(request.headers.get('content-length') || 0);
    if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
        throw new AccountGatewayError('图片请求体超过大小限制。', 413, 'invalid_request', false);
    }
    if (!request.body) {
        throw new AccountGatewayError('图片请求体为空。', 400, 'invalid_request', false);
    }

    const reader = request.body.getReader();
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maximumBytes) {
            await reader.cancel().catch(() => undefined);
            throw new AccountGatewayError('图片请求体超过大小限制。', 413, 'invalid_request', false);
        }
        chunks.push(Buffer.from(value));
    }
    if (totalBytes === 0) {
        throw new AccountGatewayError('图片请求体为空。', 400, 'invalid_request', false);
    }

    const boundedRequest = new Request(request.url || 'http://account.local/api/account/images', {
        method: 'POST',
        headers: { 'content-type': contentType },
        body: Buffer.concat(chunks, totalBytes)
    });
    try {
        return await boundedRequest.formData();
    } catch {
        throw new AccountGatewayError('图片请求格式无效。', 400, 'invalid_request', false);
    }
}

function mapProviderError(error: unknown): AccountGatewayError {
    const status =
        error && typeof error === 'object' && 'status' in error && typeof error.status === 'number'
            ? error.status
            : 502;
    if (status === 401) return new AccountGatewayError('账户 API Key 已失效。', 401, 'token_unavailable', false);
    if (status === 403) return new AccountGatewayError('上游拒绝了当前生成请求。', 403, 'upstream_forbidden', false);
    if (status === 429)
        return new AccountGatewayError('生成请求过于频繁，请稍后重试。', 429, 'upstream_rate_limited', true);
    const message = formatApiError(error, '账户生成请求失败。');
    if (/quota|insufficient|额度不足/iu.test(message)) {
        return new AccountGatewayError('账户额度不足。', 402, 'quota_insufficient', false);
    }
    return new AccountGatewayError(
        message,
        status >= 400 && status < 600 ? status : 502,
        'upstream_error',
        status >= 500
    );
}

export async function executeAccountImageRequest(
    context: AccountSessionContext,
    formData: FormData
): Promise<AccountImageResponse> {
    const mode = formText(formData, 'mode');
    const model = formText(formData, 'model');
    const prompt = formText(formData, 'prompt');
    if ((mode !== 'generate' && mode !== 'edit') || !isImageModelId(model) || !prompt) {
        throw new AccountGatewayError('生成参数不完整。', 400, 'invalid_request', false);
    }
    if (model.length > 256 || prompt.length > 100_000) {
        throw new AccountGatewayError('模型或提示词长度超出限制。', 400, 'invalid_request', false);
    }
    if (formText(formData, 'stream') === 'true') {
        throw new AccountGatewayError('账户托管端点暂不支持流式预览。', 400, 'invalid_request', false);
    }

    const parsedOptions = parseProviderOptionsJson(formText(formData, 'provider_options'));
    if (!parsedOptions.valid) {
        throw new AccountGatewayError(parsedOptions.error, 400, 'invalid_request', false);
    }
    const credential = await getAccountDefaultTokenCredential(context);
    if (!credential) throw new AccountGatewayError('账户默认 API Key 暂不可用。', 409, 'token_unavailable', true);
    const client = new OpenAI({
        apiKey: credential.apiKey,
        baseURL: normalizeOpenAICompatibleBaseUrl(context.integration.record.publicBaseUrl),
        fetch: boundedAccountProviderFetch,
        maxRetries: 0,
        timeout: ACCOUNT_IMAGE_PROVIDER_TIMEOUT_MS
    });
    const n = boundedInteger(formText(formData, 'n'), 1, 1, 10);
    const requestedFormat = outputFormat(formText(formData, 'output_format'));

    try {
        if (mode === 'generate') {
            const baseFields: Record<string, unknown> = {
                model,
                prompt,
                n,
                size: formText(formData, 'size') || 'auto',
                quality: formText(formData, 'quality') || 'auto',
                output_format: requestedFormat,
                background: formText(formData, 'background') || 'auto',
                moderation: formText(formData, 'moderation') || 'auto'
            };
            const compression = boundedInteger(formText(formData, 'output_compression'), -1, 0, 100);
            if ((requestedFormat === 'jpeg' || requestedFormat === 'webp') && compression >= 0) {
                baseFields.output_compression = compression;
            }
            const result = await client.images.generate(
                mergeRequestParams(
                    parsedOptions.value,
                    baseFields
                ) as unknown as OpenAI.Images.ImageGenerateParamsNonStreaming
            );
            const images = accountImages(result.data || [], requestedFormat);
            if (images.length === 0) throw new AccountGatewayError('上游未返回图片。', 502, 'upstream_error', true);
            return { images, ...(result.usage ? { usage: result.usage } : {}) };
        }

        const imageFiles = Array.from(formData.entries())
            .filter(([key, value]) => key.startsWith('image_') && value instanceof File)
            .map(([, value]) => value as File);
        if (imageFiles.length === 0 || imageFiles.some((file) => file.size <= 0)) {
            throw new AccountGatewayError('图片编辑需要至少一张有效参考图。', 400, 'invalid_request', false);
        }
        const constraints = getImageReferenceConstraints(model, { outputCount: n });
        const validation = validateImageReferenceFiles(imageFiles, constraints);
        if (!validation.valid) {
            throw new AccountGatewayError(
                formatImageReferenceValidationIssue(validation.issue),
                400,
                'invalid_request',
                false
            );
        }
        const mask = formData.get('mask');
        if (mask instanceof File) {
            if (
                mask.size <= 0 ||
                mask.size > constraints.maxFileBytes ||
                getReferenceImageMimeType(mask) !== 'image/png'
            ) {
                throw new AccountGatewayError('遮罩图片必须是有效且未超限的 PNG 文件。', 400, 'invalid_request', false);
            }
        }
        const baseFields: Record<string, unknown> = {
            model,
            prompt,
            image: imageFiles,
            n,
            size: formText(formData, 'size') === 'auto' ? undefined : formText(formData, 'size') || undefined,
            quality: formText(formData, 'quality') === 'auto' ? undefined : formText(formData, 'quality') || undefined,
            ...(mask instanceof File ? { mask } : {})
        };
        const result = await client.images.edit(
            mergeRequestParams(parsedOptions.value, baseFields) as unknown as OpenAI.Images.ImageEditParamsNonStreaming
        );
        const images = accountImages(result.data || [], 'png');
        if (images.length === 0) throw new AccountGatewayError('上游未返回图片。', 502, 'upstream_error', true);
        return { images, ...(result.usage ? { usage: result.usage } : {}) };
    } catch (error) {
        if (error instanceof AccountGatewayError) throw error;
        throw mapProviderError(error);
    }
}
