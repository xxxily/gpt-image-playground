function base64UrlToArrayBuffer(value: unknown): ArrayBuffer {
    if (typeof value !== 'string' || !value) return new ArrayBuffer(0);
    const padding = '='.repeat((4 - (value.length % 4)) % 4);
    const binary = window.atob(`${value}${padding}`.replace(/-/gu, '+').replace(/_/gu, '/'));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes.buffer;
}

function arrayBufferToBase64Url(value: ArrayBuffer | ArrayBufferLike | null): string {
    if (!value) return '';
    const bytes = new Uint8Array(value);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return window.btoa(binary).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/gu, '');
}

function record(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function preparePasskeyRequestOptions(payload: Record<string, unknown>): PublicKeyCredentialRequestOptions {
    const source = record(payload.publicKey ?? payload.PublicKey ?? payload.response ?? payload.Response);
    if (!source.challenge) throw new Error('Passkey options are missing a challenge.');
    const allowCredentials = Array.isArray(source.allowCredentials)
        ? source.allowCredentials.map((item) => {
              const descriptor = record(item);
              return { ...descriptor, id: base64UrlToArrayBuffer(descriptor.id) };
          })
        : undefined;
    return {
        ...source,
        challenge: base64UrlToArrayBuffer(source.challenge),
        ...(allowCredentials ? { allowCredentials } : {})
    } as PublicKeyCredentialRequestOptions;
}

export function serializePasskeyAssertion(credential: PublicKeyCredential): Record<string, unknown> {
    const response = credential.response as AuthenticatorAssertionResponse;
    return {
        id: credential.id,
        rawId: arrayBufferToBase64Url(credential.rawId),
        type: credential.type,
        authenticatorAttachment: credential.authenticatorAttachment,
        response: {
            authenticatorData: arrayBufferToBase64Url(response.authenticatorData),
            clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
            signature: arrayBufferToBase64Url(response.signature),
            userHandle: response.userHandle ? arrayBufferToBase64Url(response.userHandle) : null
        },
        clientExtensionResults: credential.getClientExtensionResults()
    };
}
