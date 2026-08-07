import { z } from 'zod';

export const accountIntegrationCreateSchema = z.object({
    name: z.string().trim().min(1).max(120),
    publicBaseUrl: z.string().trim().min(1).max(2048),
    internalBaseUrl: z.string().trim().max(2048).nullable().optional(),
    enabled: z.boolean().optional(),
    callbackMode: z.enum(['disabled', 'same-origin-gateway', 'headless-bridge']).optional(),
    gatewayOrigin: z.string().trim().max(2048).nullable().optional(),
    adminToken: z.string().trim().max(4096).nullable().optional()
});

export const accountIntegrationUpdateSchema = accountIntegrationCreateSchema
    .omit({ adminToken: true })
    .partial()
    .extend({
        adminToken: z.string().trim().max(4096).nullable().optional(),
        clearAdminToken: z.boolean().optional(),
        reason: z.string().trim().max(500).optional()
    });

export const accountIntegrationLifecycleSchema = z.object({
    confirmName: z.string().trim().min(1).max(120),
    reason: z.string().trim().min(3).max(500)
});
