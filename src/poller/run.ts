import { pollChild, type Child, type PollDeps, type PollOutcome } from '../lib/server/piyolog/sync.ts';

export function feedUrlEnvName(slug: string): string {
  return `PIYOLOG_FEED_URL_${slug.toUpperCase().replaceAll('-', '_')}`;
}

export function feedUrlFromEnv(env: NodeJS.ProcessEnv): (slug: string) => string | undefined {
  return (slug) => env[feedUrlEnvName(slug)] || undefined;
}

// 子どもを1人ずつ順に取得する。2人目以降は間隔を空ける
export async function runPoller(
  deps: PollDeps & { gapMs?: number; sleep?: (ms: number) => Promise<void> },
): Promise<{ child: string; outcome: PollOutcome }[]> {
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const children = await deps.sql<Child[]>`select id, slug from piyolog.children order by id`;
  if (children.length === 0) deps.logger.warn('no children registered');

  const results = [];
  for (const [i, child] of children.entries()) {
    if (i > 0) await sleep(deps.gapMs ?? 10_000);
    results.push({ child: child.slug, outcome: await pollChild(deps, child) });
  }
  return results;
}
