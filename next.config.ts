import type { NextConfig } from "next";

const isDesktop = !!process.env.DESKTOP_BUILD;
const isStandaloneServerBuild = process.env.NEXT_STANDALONE_BUILD === '1';
const isProduction = process.env.NODE_ENV === 'production';

function getHttpsOrigin(rawUrl: string | undefined): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function buildCsp(directives: Record<string, string[]>): string {
  return Object.entries(directives)
    .map(([key, values]) => `${key} ${values.join(' ')}`)
    .join('; ');
}

function buildSecurityHeaders() {
  const umamiOrigin = process.env.UMAMI_WEBSITE_ID?.trim()
    ? getHttpsOrigin(process.env.UMAMI_SCRIPT_URL)
    : null;
  const devEval = isProduction ? [] : ["'unsafe-eval'"];

  const commonHeaders = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()' },
  ];

  const publicCsp = buildCsp({
    'default-src': ["'self'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
    'frame-src': ['https:'],
    'object-src': ["'none'"],
    'script-src': ["'self'", "'unsafe-inline'", ...devEval, ...(umamiOrigin ? [umamiOrigin] : [])],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https:', 'http:'],
    'media-src': ["'self'", 'data:', 'blob:', 'https:', 'http:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", 'https:', 'http:'],
  });

  const adminCsp = buildCsp({
    'default-src': ["'self'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
    'frame-src': ["'none'"],
    'object-src': ["'none'"],
    'script-src': ["'self'", "'unsafe-inline'", ...devEval],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'"],
  });

  const accountCsp = buildCsp({
    'default-src': ["'self'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
    'frame-src': ["'self'", 'https://challenges.cloudflare.com', 'https://oauth.telegram.org'],
    'object-src': ["'none'"],
    'script-src': [
      "'self'",
      "'unsafe-inline'",
      ...devEval,
      'https://challenges.cloudflare.com',
      'https://telegram.org',
    ],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", 'https://challenges.cloudflare.com'],
  });

  return [
    {
      source: '/:path*',
      headers: commonHeaders,
    },
    {
      source: '/((?!admin(?:/|$)|account(?:/|$)).*)',
      headers: [{ key: 'Content-Security-Policy', value: publicCsp }],
    },
    {
      source: '/admin/:path*',
      headers: [{ key: 'Content-Security-Policy', value: adminCsp }],
    },
    {
      source: '/account/:path*',
      headers: [{ key: 'Content-Security-Policy', value: accountCsp }],
    },
  ];
}

const nextConfig: NextConfig = {
  output: isDesktop ? 'export' : isStandaloneServerBuild ? 'standalone' : undefined,
  env: {
    NEXT_PUBLIC_DESKTOP_BUILD: isDesktop ? '1' : '0',
  },
  turbopack: {
    root: process.env.DESKTOP_BUILD_PROJECT_ROOT || process.cwd(),
  },
  images: {
    unoptimized: isDesktop,
  },
  ...(isDesktop
    ? {}
    : {
        async headers() {
          return buildSecurityHeaders();
        },
      }),
};

export default nextConfig;
