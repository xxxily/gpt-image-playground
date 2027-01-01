'use client';

import { MainDesktopPanel } from './main-desktop-panel';
import { MainGeneralSection } from './main-general-section';
import { MainRuntimeStorageSection } from './main-runtime-storage-section';
import { MainSyncPanel } from './main-sync-panel';
import type { SettingsPanelProps } from './types';

export function MainSettingsPanel({ controller }: SettingsPanelProps) {
    return (
        <>
            <MainGeneralSection controller={controller} />
            <MainRuntimeStorageSection controller={controller} />
            <MainSyncPanel controller={controller} />
            <MainDesktopPanel controller={controller} />
        </>
    );
}
