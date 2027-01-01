import { NextResponse } from 'next/server';
import {
    formatS3ServerRelayBlockedMessage,
    getS3ServerConfig,
    isS3ServerRelayAllowed,
    S3_ENV_VAR_NAMES
} from '@/lib/s3-server';

function buildS3StatusResponse() {
    if (!isS3ServerRelayAllowed()) {
        return NextResponse.json({ error: formatS3ServerRelayBlockedMessage() }, { status: 400 });
    }

    const config = getS3ServerConfig();
    if (!config) {
        return NextResponse.json({
            configured: false,
            envVarsPresent: S3_ENV_VAR_NAMES.map((name) => ({
                name,
                present: !!process.env[name]
            })),
            message: 'S3 environment variables not configured on server.'
        });
    }

    return NextResponse.json({
        configured: true,
        endpoint: config.endpoint,
        region: config.region,
        bucket: config.bucket,
        forcePathStyle: config.forcePathStyle,
        allowRemoteDeletion: false,
        rootPrefix: config.rootPrefix,
        profileId: config.profileId,
        basePrefix: config.basePrefix
    });
}

export async function GET() {
    return buildS3StatusResponse();
}

export async function POST() {
    return buildS3StatusResponse();
}
