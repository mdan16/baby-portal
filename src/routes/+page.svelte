<script lang="ts">
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import AlertBanner from '#lib/components/home/AlertBanner.svelte';
  import ChildCard from '#lib/components/home/ChildCard.svelte';
  import { jstDateTime } from '#lib/format.ts';
  import { createWakeLock } from '#lib/wake-lock.svelte.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // 経過時間の表示は30秒ごと、データは60秒ごとに取り直す（表示中のときだけ）
  let clock = $state(new Date());
  const wake = createWakeLock();

  onMount(() => {
    const tick = setInterval(() => (clock = new Date()), 30_000);
    const refresh = setInterval(() => {
      if (document.visibilityState === 'visible') void invalidateAll();
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        clock = new Date();
        void invalidateAll();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    const stopWake = wake.start();
    return () => {
      clearInterval(tick);
      clearInterval(refresh);
      document.removeEventListener('visibilitychange', onVisible);
      stopWake();
    };
  });

  // データを取り直したら、経過時間もその時点に合わせる
  $effect(() => {
    void data.now;
    clock = new Date();
  });

  const lastFetch = $derived(
    data.home.children
      .map((c) => c.feed?.lastSuccessAt)
      .filter((d): d is Date => !!d)
      .sort((a, b) => b.getTime() - a.getTime())[0],
  );
</script>

<div class="page">
  <header class="top">
    <h1>子育てポータル</h1>
    <div class="me">
      {#if data.user}<span>{data.user.displayName}</span>{/if}
      <form method="POST" action="/auth/logout"><button class="link">ログアウト</button></form>
    </div>
  </header>

  <AlertBanner alerts={data.home.alerts} />

  {#if data.home.children.length === 0}
    <p class="muted">子どもが登録されていません（管理者が CLI で登録します）。</p>
  {/if}

  <div class="cards">
    {#each data.home.children as home (home.child.id)}
      <ChildCard {home} now={data.now} {clock} />
    {/each}
  </div>

  <footer class="muted">
    <span>最終取得：{lastFetch ? jstDateTime(lastFetch, clock) : '—'}</span>
    {#if wake.supported}
      <label class="wake">
        <input type="checkbox" checked={wake.enabled} onchange={(e) => wake.set(e.currentTarget.checked)} />
        画面を消さない
      </label>
    {/if}
  </footer>
</div>

<style>
  .page {
    max-width: 64rem;
    margin: 0 auto;
    padding: 0.75rem 1rem 2rem;
    display: grid;
    gap: 1rem;
  }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  h1 {
    margin: 0;
    font-size: 1.05rem;
  }
  .me {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    font-size: 0.9rem;
    color: var(--muted);
  }
  .me form {
    margin: 0;
  }
  .link {
    font: inherit;
    background: none;
    border: 0;
    padding: 0;
    color: var(--accent);
    cursor: pointer;
  }
  .cards {
    display: grid;
    gap: 1rem;
  }
  @media (min-width: 52rem) {
    .cards {
      grid-template-columns: repeat(auto-fit, minmax(24rem, 1fr));
    }
  }
  footer {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.5rem;
    font-size: 0.85rem;
  }
  .wake {
    display: inline-flex;
    gap: 0.35rem;
    align-items: center;
  }
  .muted {
    color: var(--muted);
  }
</style>
