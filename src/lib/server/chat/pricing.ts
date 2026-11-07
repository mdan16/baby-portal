// 1M トークンあたりの単価（USD、2026-10 時点。docs/design.md 6.0.3 / 6.6）
type Price = { input: number; output: number };

const PRICES: Record<string, Price> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
};
const FALLBACK = PRICES['claude-sonnet-5-5']!; // 表に無いモデル（振り替え先など）は高めに数える
const CACHE_READ = 0.1;
const CACHE_WRITE = 1.25;

export type TokenUsage = { input: number; output: number; cacheRead: number; cacheWrite: number };

export function costUsd(model: string, u: TokenUsage): number {
  const p = PRICES[model] ?? FALLBACK;
  const usd = (u.input * p.input + u.output * p.output + u.cacheRead * p.input * CACHE_READ + u.cacheWrite * p.input * CACHE_WRITE) / 1e6;
  return Math.round(usd * 1e6) / 1e6;
}
