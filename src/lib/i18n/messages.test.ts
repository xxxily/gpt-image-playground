import { describe, expect, it } from 'vitest';
import { SUPPORTED_APP_LANGUAGES } from './language';
import { APP_MESSAGES, messages } from './messages';
import { ADMIN_AND_ACCOUNT_MESSAGES } from './messages/admin-account';
import { ASSETS_MESSAGES } from './messages/assets';
import { COMMON_MESSAGES } from './messages/common';
import { EDITING_FORM_MESSAGES } from './messages/editing-form';
import { HISTORY_MESSAGES } from './messages/history';
import { MODEL_MESSAGES } from './messages/models';
import { SETTINGS_MESSAGES } from './messages/settings';
import { SYNC_SHARE_MESSAGES } from './messages/sync-share';
import { WORKBENCH_MESSAGES } from './messages/workbench';
import { getMessageKeySet } from './translator';

const DOMAIN_PACKS = [
    ['common', COMMON_MESSAGES],
    ['workbench', WORKBENCH_MESSAGES],
    ['editing-form', EDITING_FORM_MESSAGES],
    ['history', HISTORY_MESSAGES],
    ['settings', SETTINGS_MESSAGES],
    ['assets', ASSETS_MESSAGES],
    ['sync-share', SYNC_SHARE_MESSAGES],
    ['admin-account', ADMIN_AND_ACCOUNT_MESSAGES],
    ['models', MODEL_MESSAGES]
] as const;

describe('i18n message resources', () => {
    it('keeps all language packs on the same key set', () => {
        const [baseLanguage, ...otherLanguages] = SUPPORTED_APP_LANGUAGES;
        const baseKeys = getMessageKeySet(baseLanguage);

        for (const language of otherLanguages) {
            expect(getMessageKeySet(language)).toEqual(baseKeys);
        }
        expect(messages).toBe(APP_MESSAGES);
    });

    it('keeps each domain message module synchronized across languages with zero cross-module duplicates', () => {
        const seenKeys = new Map<string, string>();
        const duplicates: string[] = [];

        for (const [packName, pack] of DOMAIN_PACKS) {
            const zhKeys = Object.keys(pack['zh-CN']).sort();
            const enKeys = Object.keys(pack['en-US']).sort();
            expect(enKeys).toEqual(zhKeys);

            for (const key of zhKeys) {
                const owner = seenKeys.get(key);
                if (owner) {
                    duplicates.push(`${key} (${owner} & ${packName})`);
                } else {
                    seenKeys.set(key, packName);
                }
            }
        }

        expect(duplicates).toEqual([]);
    });

    it('provides Phase 5 model capability and note keys in every language', () => {
        const requiredPhase5Keys = [
            'quality.auto',
            'quality.low',
            'quality.medium',
            'quality.high',
            'quality.xhigh',
            'quality.max',
            'complexity.label',
            'complexity.hint',
            'complexity.low',
            'complexity.medium',
            'complexity.high',
            'gemini.thinkingLevel.label',
            'gemini.thinkingLevel.hint',
            'gemini.thinkingLevel.minimal',
            'gemini.thinkingLevel.medium',
            'gemini.thinkingLevel.high',
            'gemini.googleSearch.label',
            'gemini.googleSearch.hint',
            'seedream.transparentPngNotice',
            'models.tier.flagship',
            'models.tier.balanced',
            'models.tier.fast',
            'models.pricing.dynamicNote',
            'models.note.gptImage26',
            'models.note.nanoBanana3',
            'models.note.seedream55'
        ];

        for (const language of SUPPORTED_APP_LANGUAGES) {
            for (const key of requiredPhase5Keys) {
                expect(APP_MESSAGES[language][key]?.trim()).toBeTruthy();
            }
        }
    });
});
