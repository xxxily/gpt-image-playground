import type { AppLanguage } from './language';
import { ADMIN_AND_ACCOUNT_MESSAGES } from './messages/admin-account';
import { ASSETS_MESSAGES } from './messages/assets';
import { COMMON_MESSAGES } from './messages/common';
import { EDITING_FORM_MESSAGES } from './messages/editing-form';
import { HISTORY_MESSAGES } from './messages/history';
import { MODEL_MESSAGES } from './messages/models';
import { SETTINGS_MESSAGES } from './messages/settings';
import { SYNC_SHARE_MESSAGES } from './messages/sync-share';
import { WORKBENCH_MESSAGES } from './messages/workbench';

export type I18nMessages = Record<string, string>;

export const APP_MESSAGES: Record<AppLanguage, I18nMessages> = {
    'zh-CN': {
        ...COMMON_MESSAGES['zh-CN'],
        ...WORKBENCH_MESSAGES['zh-CN'],
        ...EDITING_FORM_MESSAGES['zh-CN'],
        ...HISTORY_MESSAGES['zh-CN'],
        ...SETTINGS_MESSAGES['zh-CN'],
        ...ASSETS_MESSAGES['zh-CN'],
        ...SYNC_SHARE_MESSAGES['zh-CN'],
        ...ADMIN_AND_ACCOUNT_MESSAGES['zh-CN'],
        ...MODEL_MESSAGES['zh-CN']
    },
    'en-US': {
        ...COMMON_MESSAGES['en-US'],
        ...WORKBENCH_MESSAGES['en-US'],
        ...EDITING_FORM_MESSAGES['en-US'],
        ...HISTORY_MESSAGES['en-US'],
        ...SETTINGS_MESSAGES['en-US'],
        ...ASSETS_MESSAGES['en-US'],
        ...SYNC_SHARE_MESSAGES['en-US'],
        ...ADMIN_AND_ACCOUNT_MESSAGES['en-US'],
        ...MODEL_MESSAGES['en-US']
    }
};

export const messages = APP_MESSAGES;
