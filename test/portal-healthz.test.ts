import { describe, expect, it } from 'vitest';
import { GET } from '../src/routes/healthz/+server.ts';

describe('/healthz', () => {
  it('DB に触れずに ok を返す', async () => {
    const res = await GET({} as Parameters<typeof GET>[0]);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});
