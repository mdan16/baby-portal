<script lang="ts">
  import AppHeader from '#lib/components/AppHeader.svelte';
  import DaySummary from '#lib/components/piyolog/DaySummary.svelte';
  import EventItem from '#lib/components/piyolog/EventItem.svelte';
  import HealthItem from '#lib/components/timeline/HealthItem.svelte';
  import WeekStrip from '#lib/components/timeline/WeekStrip.svelte';
  import { dayLabel, type TimelineKind } from '#lib/format.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const childQ = $derived(data.child && data.children.length > 1 ? `child=${data.child.id}` : '');
  // 日付と分類を保ったまま、どちらかを変えたリンク（今日の日付は省く）
  function q(o: { date?: string; kinds?: TimelineKind[] } = {}) {
    const date = o.date ?? data.timeline?.date ?? data.today;
    const kinds = o.kinds ?? data.kinds;
    const s = [childQ, date === data.today ? '' : `date=${date}`, ...kinds.map((k) => `kind=${k}`)].filter(Boolean).join('&');
    return `/timeline${s ? `?${s}` : ''}`;
  }
  const toggle = (k: TimelineKind) => (data.kinds.includes(k) ? data.kinds.filter((x) => x !== k) : [...data.kinds, k]);
</script>

<div class="page">
  <AppHeader user={data.user} />

  {#if !data.child || !data.timeline}
    <section class="card"><p class="muted">子どもが登録されていません。</p></section>
  {:else}
    {@const t = data.timeline}
    {#if data.children.length > 1}
      <nav class="pills" aria-label="子ども">
        {#each data.children as c (c.id)}
          <a href="/timeline?child={c.id}" aria-current={c.id === data.child.id ? 'page' : undefined}>{c.displayName}</a>
        {/each}
      </nav>
    {/if}

    <WeekStrip week={t.week} date={t.date} prevWeek={t.prevWeek} nextWeek={t.nextWeek} href={(d) => q({ date: d })} />

    <nav class="pills" aria-label="分類">
      <a href={q({ kinds: [] })} aria-current={data.kinds.length === 0 ? 'page' : undefined}>すべて</a>
      {#each data.kindTabs as k (k.key)}
        <a href={q({ kinds: toggle(k.key) })} aria-current={data.kinds.includes(k.key) ? 'page' : undefined}>{k.label}</a>
      {/each}
    </nav>

    <section class="card">
      <div class="head">
        {#if t.prevDay}<a href={q({ date: t.prevDay })}>‹ 前の日</a>{:else}<span></span>{/if}
        <h2>{dayLabel(t.date)}</h2>
        {#if t.nextDay}<a href={q({ date: t.nextDay })}>次の日 ›</a>{:else}<span></span>{/if}
      </div>
      <DaySummary summary={t.summary} />
      <p class="small"><a href="/piyolog/{t.date}{childQ ? `?${childQ}` : ''}">ぴよログの記録</a></p>

      {#if t.health.length === 0 && t.events.length === 0}
        <p class="muted empty">記録なし</p>
      {:else}
        <ul>
          {#each t.health as h (`${h.kind}-${h.id}-${h.tag}`)}
            <li><HealthItem item={h} /></li>
          {/each}
          {#each t.events as row (row.eventId)}
            <li><EventItem {row} /></li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}
</div>

<style>
  .page {
    max-width: 48rem;
    margin: 0 auto;
    padding: 0.75rem 1rem 2rem;
    display: grid;
    gap: 0.8rem;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 1rem;
    padding: 1rem 1.1rem;
    display: grid;
    gap: 0.5rem;
  }
  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .pills a {
    padding: 0.25rem 0.7rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    color: var(--muted);
    text-decoration: none;
    font-size: 0.88rem;
  }
  .pills a[aria-current='page'] {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-text);
  }
  .head {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    font-size: 0.9rem;
  }
  .head a:last-child {
    text-align: right;
  }
  h2 {
    margin: 0;
    font-size: 1.05rem;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li + li {
    border-top: 1px solid var(--border);
  }
  .empty {
    opacity: 0.7;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 0.85rem;
  }
  p {
    margin: 0;
  }
  a {
    color: var(--accent);
  }
</style>
