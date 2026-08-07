import { z } from 'zod';

export const accountAdminUserActionSchema = z
    .object({
        action: z.enum(['enable', 'disable', 'adjust-quota', 'reset-passkey', 'reset-2fa']),
        reason: z.string().trim().min(3).max(500),
        mode: z.enum(['add', 'subtract', 'override']).optional(),
        value: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional()
    })
    .superRefine((value, context) => {
        if (value.action !== 'adjust-quota') return;
        if (!value.mode) context.addIssue({ code: 'custom', message: '额度调整模式不能为空。', path: ['mode'] });
        if (value.value === undefined) {
            context.addIssue({ code: 'custom', message: '额度调整值不能为空。', path: ['value'] });
        }
        if (value.mode !== 'override' && value.value === 0) {
            context.addIssue({ code: 'custom', message: '增加或扣减额度必须大于 0。', path: ['value'] });
        }
    });
