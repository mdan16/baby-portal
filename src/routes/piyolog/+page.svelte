<script lang="ts">
  import AppHeader from '#lib/components/AppHeader.svelte';
  import DaySummary from '#lib/components/piyolog/DaySummary.svelte';
  import { dayLabel, jstStamp } from '#lib/format.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const childQ = $derived(data.child && data.children.length > 1 ? `child=${data.child.id}` : '');
  const q = (...parts: string[]) => {
    const s = parts.filter(Boolean).join('&');
    return s ? `?${s}` : '';
  };
  const monthLabel = (m: string) => `${Number(m.slice(0, 4))}年${Number(m.slice(5, 7))}月`;
  const range = (r: { first: string; last: string }) => `${r.first.replaceAll('-', '/')}〜${r.last.replaceAll('-', '/')}`;
</script>

<div class="page">
  <AppHeader user={data.user} />

  {#if !data.child}
    <section class="card"><p class="muted">子どもが登録されていません。</p></section>
  {:else}
    {#if data.children.length > 1}
      <nav class="pills" aria-label="子ども">
        {#each data.children as c (c.id)}
          <a href="?child={c.id}&month={data.month}" aria-current={c.id === data.child.id ? 'page' : undefined}>{c.displayName}</a>
        {/each}
      </nav>
    {/if}

    {#if data.status}
      <section class="card">
        <h2>取り込みの状況</h2>
        <dl class="status">
          <div><dt>テキストから</dt><dd>{data.status.text ? `${data.status.text.count}件（${range(data.status.text)}）` : 'なし'}</dd></div>
          <div>
            <dt>フィードから</dt>
            <dd>
              {data.status.feed ? `${data.status.feed.count}件（${range(data.status.feed)}）` : 'なし'}
              {#if data.status.lastSuccessAt}<br /><span class="muted small">最終取得 {jstStamp(data.status.lastSuccessAt)}</span>{/if}
            </dd>
          </div>
          <div>
            <dt>フィードの始まり</dt>
            <dd>
              {#if data.status.boundary}
                {jstStamp(data.status.boundary)}<br /><span class="muted small">これより前はテキストから取り込み、これ以降はフィードに無い記録だけをテキストで補います</span>
              {:else}
                まだ取得していません
              {/if}
            </dd>
          </div>
        </dl>
        <p class="muted small">件数は削除済みを含みません。</p>
      </section>
    {/if}

    <section class="card">
      <div class="head">
        {#if data.days?.prevMonth}<a href={q(childQ, `month=${data.days.prevMonth}`)}>‹ 前の月</a>{:else}<span></span>{/if}
        <h2>{monthLabel(data.month)}</h2>
        {#if data.days?.nextMonth}<a href={q(childQ, `month=${data.days.nextMonth}`)}>次の月 ›</a>{:else}<span></span>{/if}
      </div>
      {#if !data.days || (data.days.days.length === 0 && !data.days.prevMonth && !data.days.nextMonth)}
        <p class="muted">記録がありません。</p>
      {:else if data.days.days.length === 0}
        <p class="muted">この月の記録はありません。</p>
      {:else}
        <ul>
          {#each data.days.days as d (d.day)}
            <li class:empty={d.count === 0}>
              <a href="/piyolog/{d.day}{q(childQ)}">
                <span class="day">{dayLabel(d.day)}</span>
                {#if d.count === 0}
                  <span class="muted">記録なし</span>
                {:else}
                  <span class="count">{d.count}件<span class="muted small">（テキスト {d.textCount} / フィード {d.feedCount}）</span></span>
                  <DaySummary summary={d.summary} />
                {/if}
              </a>
            </li>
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
    gap: 1rem;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 1rem;
    padding: 1rem 1.1rem;
  }
  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .pills a {
    padding: 0.3rem 0.75rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    color: var(--muted);
    text-decoration: none;
    font-size: 0.92rem;
  }
  .pills a[aria-current='page'] {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-text);
  }
  h2 {
    margin: 0;
    font-size: 1rem;
  }
  .status {
    margin: 0.5rem 0;
    display: grid;
    gap: 0.4rem;
  }
  .status div {
    display: grid;
    grid-template-columns: 8rem 1fr;
  }
  .status dt {
    color: var(--muted);
  }
  .status dd {
    margin: 0;
  }
  .head {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    margin-bottom: 0.5rem;
  }
  .head a:last-child {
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
  li a {
    display: grid;
    gap: 0.1rem;
    padding: 0.55rem 0;
    color: inherit;
    text-decoration: none;
  }
  li.empty {
    opacity: 0.6;
  }
  .day {
    font-weight: 600;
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
