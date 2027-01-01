import { isEnabledEnvFlag } from '@/lib/connection-policy';
import { NextResponse } from 'next/server';

export async function GET() {
    const hasEnvApiKey = Boolean(process.env.OPENAI_API_KEY?.trim());
    const hasEnvGeminiApiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
    const hasEnvSensenovaApiKey = Boolean(process.env.SENSENOVA_API_KEY?.trim());
    const hasEnvSeedreamApiKey = Boolean(process.env.SEEDREAM_API_KEY?.trim());
    const hasEnvPolishingPrompt = Boolean(process.env.POLISHING_PROMPT?.trim());
    const hasEnvVisionTextApiKey = Boolean(process.env.VISION_TEXT_API_KEY?.trim());
    const hasEnvVisionTextSystemPrompt = Boolean(process.env.VISION_TEXT_SYSTEM_PROMPT?.trim());
    const clientDirectLinkPriority = isEnabledEnvFlag(
        process.env.CLIENT_DIRECT_LINK_PRIORITY || process.env.NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY
    );

    return NextResponse.json({
        hasEnvApiKey,
        hasEnvGeminiApiKey,
        hasEnvSensenovaApiKey,
        hasEnvSeedreamApiKey,
        hasEnvPolishingPrompt,
        hasEnvVisionTextApiKey,
        hasEnvVisionTextSystemPrompt,
        clientDirectLinkPriority
    });
}
