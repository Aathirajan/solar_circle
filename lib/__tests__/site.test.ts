import { describe, expect, it } from 'vitest';
import { PROJECT_URL, authCallbackUrl, normalizeSiteUrl, siteUrl } from '../site';

describe('site url', () => {
  it('defaults to the project URL', () => {
    expect(PROJECT_URL).toBe('https://solar-circle.vercel.app');
    expect(siteUrl({})).toBe(PROJECT_URL);
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: '' })).toBe(PROJECT_URL);
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: 'not a url' })).toBe(PROJECT_URL);
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: 'javascript:alert(1)' })).toBe(PROJECT_URL);
  });
  it('uses the configured URL, without a trailing slash', () => {
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: 'https://solar-circle.vercel.app/' })).toBe(PROJECT_URL);
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: 'https://example.in' })).toBe('https://example.in');
  });
  it('keeps localhost for local dev but never on a Vercel production build', () => {
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' })).toBe('http://localhost:3000');
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: 'http://localhost:3000', VERCEL_ENV: 'preview' })).toBe('http://localhost:3000');
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: 'http://localhost:3000', VERCEL_ENV: 'production' })).toBe(PROJECT_URL);
  });
  it('builds the auth callback', () => {
    expect(authCallbackUrl({})).toBe(`${PROJECT_URL}/auth/callback`);
  });
  it('normalizes', () => {
    expect(normalizeSiteUrl(' https://a.in/x/ ')).toBe('https://a.in/x');
    expect(normalizeSiteUrl(undefined)).toBeNull();
  });
});
