<script lang="ts">
  import { enhance } from '$app/forms';
  import AppHeader from '#lib/components/AppHeader.svelte';
  import { jstDateTime } from '#lib/format.ts';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const now = new Date();
  const YEN_PER_USD = 150;
</script>

<div class="page">
  <AppHeader user={data.user} />

  <section class="card">
    <h2>チャット</h2>
    <form method="POST" action="?/memo" use:enhance>
      <p>
        ぴよログの記録のメモを Claude に渡すと、メモの内容も踏まえて答えます。メモは Anthropic（Claude の提供元）に送られます。健康記録（既往歴・薬など）は、この設定にかかわらずチャットで参照されます。
      </p>
      <p class="state">いまは <strong>{data.shareMemo ? '渡す' : '渡さない'}</strong> 設定です。</p>
      <input type="hidden" name="share" value={data.shareMemo ? 'off' : 'on'} />
      <button class="secondary">{data.shareMemo ? 'メモを渡さないようにする' : 'メモを渡すようにする'}</button>
      {#if form?.saved}<span class="muted" role="status">保存しました</span>{/if}
    </form>
  </section>

  <section class="card">
    <h2>ぴよログ</h2>
    <p><a href="/piyolog">取り込みの状況と記録の一覧</a></p>
  </section>

  <section class="card">
    <h2>今月の利用額（{data.cost.month}）</h2>
    <p class="amount">${data.cost.usd.toFixed(2)}<span class="muted">（概算 {Math.round(data.cost.usd * YEN_PER_USD)} 円）</span></p>
    <p class="muted small">夫婦の合計です。月の上限は Anthropic Console で設定しています。</p>
  </section>

  <section class="card">
    <h2>{data.user?.displayName}さんのパスキー</h2>
    {#if data.passkeys.length === 0}
      <p class="muted">登録されていません。</p>
    {:else}
      <ul>
        {#each data.passkeys as p, i (i)}
          <li>
            <span>{p.label}</span>
            <span class="muted small">登録 {jstDateTime(p.createdAt, now)}・最終利用 {p.lastUsedAt ? jstDateTime(p.lastUsedAt, now) : '—'}</span>
          </li>
        {/each}
      </ul>
    {/if}
    <p class="muted small">新しい端末で使うときは、管理者に招待リンクを発行してもらってください。</p>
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
  }
  h2 {
    margin: 0 0 0.5rem;
    font-size: 1rem;
  }
  p {
    margin: 0 0 0.6rem;
  }
  .amount {
    font-size: 1.6rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .amount span {
    font-size: 0.95rem;
    font-weight: 400;
    margin-left: 0.4rem;
  }
  .secondary {
    font: inherit;
    padding: 0.55rem 0.9rem;
    border-radius: 0.7rem;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--text);
    cursor: pointer;
    margin-right: 0.6rem;
  }
  ul {
    list-style: none;
    margin: 0 0 0.6rem;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }
  li {
    display: grid;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 0.85rem;
  }
</style>
