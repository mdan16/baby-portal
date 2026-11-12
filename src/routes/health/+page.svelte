<script lang="ts">
  import AppHeader from '#lib/components/AppHeader.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const q = (kind: string, child: number | undefined) => `?kind=${kind}${child && data.children.length > 1 ? `&child=${child}` : ''}`;
</script>

<div class="page">
  <AppHeader user={data.user} />

  {#if data.pending > 0}
    <a class="pending" href="/health/pending">確認待ちの記録が{data.pending}件あります</a>
  {/if}

  {#if !data.child}
    <section class="card"><p class="muted">子どもが登録されていません。</p></section>
  {:else}
    {#if data.children.length > 1}
      <nav class="pills" aria-label="子ども">
        {#each data.children as c (c.id)}
          <a href={q(data.kind, c.id)} aria-current={c.id === data.child.id ? 'page' : undefined}>{c.displayName}</a>
        {/each}
      </nav>
    {/if}
    <nav class="tabs" aria-label="記録の種類">
      {#each data.tabs as t (t.kind)}
        <a href={q(t.kind, data.child.id)} aria-current={t.kind === data.kind ? 'page' : undefined}>{t.label}</a>
      {/each}
    </nav>

    <section class="card">
      <div class="head">
        <h2>{data.kindLabel}</h2>
        <a class="button" href="/health/{data.kind}/new?child={data.child.id}">追加</a>
      </div>
      {#if data.items.length === 0}
        <p class="muted">まだ記録がありません。</p>
      {:else}
        <ul>
          {#each data.items as item (item.id)}
            <li>
              <a href="/health/{data.kind}/{item.id}">
                <span class="title">{item.title}</span>
                <span class="muted small">
                  {item.date ?? '日付なし'}{#if item.fromChat}・チャットから{/if}
                </span>
                {#each item.details as d, i (i)}<span class="detail small">{d}</span>{/each}
              </a>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
    <p class="small"><a href="/health/summary{data.children.length > 1 ? `?child=${data.child.id}` : ''}">受診用のまとめを見る</a></p>
  {/if}
</div>

<style>
  .pending {
    display: block;
    padding: 0.7rem 1rem;
    border-radius: 0.75rem;
    background: var(--caution-bg);
    color: var(--caution-text);
    font-weight: 600;
    text-decoration: none;
  }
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
  .tabs,
  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .tabs a,
  .pills a {
    padding: 0.3rem 0.75rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    color: var(--muted);
    text-decoration: none;
    font-size: 0.92rem;
  }
  .tabs a[aria-current='page'],
  .pills a[aria-current='page'] {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-text);
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.5rem;
  }
  h2 {
    margin: 0;
    font-size: 1rem;
  }
  .button {
    padding: 0.4rem 0.9rem;
    border-radius: 0.7rem;
    background: var(--accent);
    color: var(--accent-text);
    text-decoration: none;
    font-weight: 600;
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
    padding: 0.6rem 0;
    color: inherit;
    text-decoration: none;
  }
  .title {
    font-weight: 600;
    white-space: pre-wrap;
  }
  .detail {
    color: var(--muted);
    white-space: pre-wrap;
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
