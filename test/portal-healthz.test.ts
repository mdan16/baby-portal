import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/lib/server/portal/config.ts';

const ok = { DATABASE_URL: 'postgres://portal:pw@postgres:5432/babyportal', PORTAL_ORIGIN: 'https://portal.example.ts.net' };

describe('loadConfig', () => {
  it('正しい値を受け付ける。API キーは無くてもよく、モデルには既定がある', () => {
    expect(loadConfig(ok)).toEqual({ ...ok, ANTHROPIC_API_KEY: undefined, MODEL_DAILY: 'claude-haiku-5-5', MODEL_CONSULT: 'claude-sonnet-5-5' });
    expect(loadConfig({ ...ok, ANTHROPIC_API_KEY: '', MODEL_DAILY: 'm' })).toMatchObject({ ANTHROPIC_API_KEY: undefined, MODEL_DAILY: 'm' });
  });

  it('不正なら変数の名前だけを出し、値は出さない', () => {
    const bad = { DATABASE_URL: 'mysql://secret-password@x', PORTAL_ORIGIN: 'https://portal.example.ts.net/' };
    expect(() => loadConfig(bad)).toThrow('portal の環境変数が不正です：DATABASE_URL, PORTAL_ORIGIN');
    try {
      loadConfig(bad);
    } catch (e) {
      expect((e as Error).message).not.toContain('secret-password');
    }
  });
});

describe('/healthz', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('設定が正しければ ok、DB には触れない', async () => {
    vi.stubEnv('DATABASE_URL', ok.DATABASE_URL);
    vi.stubEnv('PORTAL_ORIGIN', ok.PORTAL_ORIGIN);
    const { GET } = await import('../src/routes/healthz/+server.ts');
    const res = await GET({} as Parameters<typeof GET>[0]);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('設定が足りなければ 500', async () => {
    vi.stubEnv('DATABASE_URL', ok.DATABASE_URL);
    vi.stubEnv('PORTAL_ORIGIN', '');
    const { GET } = await import('../src/routes/healthz/+server.ts');
    const res = await GET({} as Parameters<typeof GET>[0]);
    expect(res.status).toBe(500);
  });
});
