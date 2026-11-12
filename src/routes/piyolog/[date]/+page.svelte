<script lang="ts">
  import AppHeader from '#lib/components/AppHeader.svelte';
  import DaySummary from '#lib/components/piyolog/DaySummary.svelte';
  import EventItem from '#lib/components/piyolog/EventItem.svelte';
  import { dayLabel, eventLabel } from '#lib/format.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const childQ = $derived(data.children.length > 1 ? `child=${data.child.id}` : '');
  // 種類と削除済みの表示を保ったまま、どれかを変えたリンク
  function q(o: { type?: string | null; deleted?: boolean } = {}) {
    const type = o.type === undefined ? data.type : o.type;
    const deleted = o.deleted ?? data.includeDeleted;
    const s = [childQ, type ? `type=${encodeURIComponent(type)}` : '', deleted ? 'deleted=1' : ''].filter(Boolean).join('&');
    return s ? `?${s}` : '';
  }
  const dayQ = $derived(childQ ? `?${childQ}` : '');
</script>

<div class="page">
  <AppHeader user={data.user} />

  <section class="card">
    <div class="head">
      {#if data.day.prevDay}<a href="/piyolog/{data.day.prevDay}{dayQ}">‹ {dayLabel(data.day.prevDay)}</a>{:else}<span></span>{/if}
      <h2>{data.children.length > 1 ? `${data.child.displayName}・` : ''}{dayLabel(data.date)}</h2>
      {#if data.day.nextDay}<a href="/piyolog/{data.day.nextDay}{dayQ}">{dayLabel(data.day.nextDay)} ›</a>{:else}<span></span>{/if}
    </div>
    <DaySummary summary={data.day.summary} />
    <p class="small"><a href="/piyolog?{[childQ, `month=${data.date.slice(0, 7)}`].filter(Boolean).join('&')}">月の一覧へ</a></p>
  </section>

  <nav class="pills" aria-label="種類">
    <a href={q({ type: null })} aria-current={data.type === null ? 'page' : undefined}>すべて {data.day.total}</a>
    {#each data.day.typeCounts as t (t.type)}
      <a href={q({ type: t.type })} aria-current={data.type === t.type ? 'page' : undefined}>{eventLabel(t.type)} {t.count}</a>
    {/each}
  </nav>

  <section class="card">
    <p class="small toggle">
      <a href={q({ deleted: !data.includeDeleted })}>{data.includeDeleted ? '削除済みを隠す' : '削除済みも出す'}</a>
    </p>
    {#if data.day.rows.length === 0}
      <p class="muted">{data.type === null ? 'この日の記録はありません。' : '該当する記録はありません。'}</p>
    {:else}
      <ul>
        {#each data.day.rows as row (row.eventId)}
          <li><EventItem {row} detail /></li>
        {/each}
      </ul>
    {/if}
  </section>
</div>

<style>
  .page {
    max-width: 48rem;
    margin: 0 auto;
    padding: 0.75rem 1rem 2rem;
    display: grid;
    gap: 1rem;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 1rem;
    padding: 1rem 1.1rem;
    display: grid;
    gap: 0.5rem;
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
  .toggle {
    text-align: right;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li + li {
    border-top: 1px solid var(--border);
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
