import { z } from 'zod';

const runtimeSchema = z.enum(['web', 'tauri-desktop', 'tauri-android']).default('web');
const optionalShortString = z.string().trim().max(4096).optional();
const externalNextPath = z.string().trim().max(2048).optional();

export const accountLoginSchema = z.object({
    username: z.string().trim().min(1).max(128),
    password: z.string().min(1).max(256),
    turnstileToken: optionalShortString,
    runtime: runtimeSchema.optional()
});

export const accountRegisterSchema = z.object({
    username: z.string().trim().min(1).max(128),
    password: z.string().min(8).max(256),
    email: z.string().trim().email().max(320).optional(),
    verificationCode: z.string().trim().max(64).optional(),
    affiliateCode: z.string().trim().max(128).optional(),
    turnstileToken: optionalShortString,
    userAgreementAccepted: z.boolean().optional(),
    privacyPolicyAccepted: z.boolean().optional(),
    runtime: runtimeSchema.optional()
});

export const accountEmailVerificationSchema = z.object({
    email: z.string().trim().email().max(320),
    turnstileToken: optionalShortString
});

export const accountPasswordResetRequestSchema = z.object({
    email: z.string().trim().email().max(320),
    turnstileToken: optionalShortString
});

export const accountTwoFactorVerifySchema = z.object({
    flowId: z.string().trim().min(1).max(256),
    code: z.string().trim().min(4).max(16),
    runtime: runtimeSchema.optional()
});

export const accountOAuthStartSchema = z.object({
    method: z.enum(['github', 'discord', 'linuxdo', 'oidc', 'custom-oauth']),
    providerSlug: z.string().trim().min(1).max(64).optional(),
    affiliateCode: z.string().trim().max(128).optional(),
    nextPath: externalNextPath,
    userAgreementAccepted: z.boolean().optional(),
    privacyPolicyAccepted: z.boolean().optional(),
    runtime: runtimeSchema.optional()
});

export const accountPasskeyBeginSchema = z.object({
    nextPath: externalNextPath,
    userAgreementAccepted: z.boolean().optional(),
    privacyPolicyAccepted: z.boolean().optional(),
    runtime: runtimeSchema.optional()
});

export const accountPasskeyFinishSchema = z.object({
    flowId: z.string().trim().min(1).max(256),
    credential: z.object({}).catchall(z.unknown())
});

export const accountWechatLoginSchema = z.object({
    code: z.string().trim().min(1).max(128),
    userAgreementAccepted: z.boolean().optional(),
    privacyPolicyAccepted: z.boolean().optional(),
    runtime: runtimeSchema.optional()
});

const telegramScalar = z.union([z.string().trim().min(1).max(2048), z.number().finite()]);

export const accountTelegramLoginSchema = z.object({
    authorization: z.object({
        id: telegramScalar,
        auth_date: telegramScalar,
        hash: z.string().trim().min(1).max(256),
        first_name: z.string().max(256).optional(),
        last_name: z.string().max(256).optional(),
        username: z.string().max(256).optional(),
        photo_url: z.string().url().max(2048).optional(),
        lang: z.string().max(32).optional()
    }),
    userAgreementAccepted: z.boolean().optional(),
    privacyPolicyAccepted: z.boolean().optional(),
    runtime: runtimeSchema.optional()
});

export const accountSessionDeleteSchema = z
    .object({
        sessionId: z.string().trim().min(1).max(256).optional(),
        revokeOthers: z.boolean().optional()
    })
    .refine((value) => Boolean(value.sessionId) !== Boolean(value.revokeOthers), {
        message: '必须指定一个会话，或选择退出其他设备。'
    });

export const accountTokenCreateSchema = z.object({
    name: z.string().trim().min(1).max(120),
    expiredTime: z.coerce.number().int().min(-1).optional(),
    remainQuota: z.coerce.number().int().min(0).optional(),
    unlimitedQuota: z.boolean().optional(),
    group: z.string().trim().min(1).max(64).optional(),
    modelLimitsEnabled: z.boolean().optional(),
    modelLimits: z.array(z.string().trim().min(1).max(160)).max(200).optional(),
    allowIps: z.array(z.string().trim().min(1).max(128)).max(100).optional(),
    makeDefault: z.boolean().optional()
});

export const accountTokenUpdateSchema = accountTokenCreateSchema
    .omit({ makeDefault: true })
    .partial()
    .extend({
        tokenId: z.string().trim().min(1).max(256),
        status: z.coerce.number().int().optional()
    });

export const accountTokenDeleteSchema = z.object({
    tokenId: z.string().trim().min(1).max(256)
});

export const accountTokenRevealSchema = z.object({
    password: z.string().min(1).max(256),
    twoFactorCode: z.string().trim().min(4).max(16).optional(),
    turnstileToken: optionalShortString
});

export const accountTokenDefaultSchema = accountTokenRevealSchema;

export const accountWalletRedeemSchema = z.object({
    code: z.string().trim().min(1).max(256)
});
