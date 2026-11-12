<script lang="ts">
  import AppHeader from '#lib/components/AppHeader.svelte';
  import PendingCard from '#lib/components/health/PendingCard.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<div class="page">
  <AppHeader user={data.user} />
  <p class="small"><a href="/health">← 健康記録</a></p>
  <section class="card">
    <h2>確認待ちの記録</h2>
    <p class="muted small">チャットで提案された記録です。保存するまで健康記録には入りません。夫婦のどちらでも保存・取り消しできます。</p>
    {#if data.cards.length === 0}
      <p class="muted">確認待ちの記録はありません。</p>
    {:else}
      {#each data.cards as c (c.id)}<PendingCard card={c} />{/each}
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
  }
  h2 {
    margin: 0 0 0.3rem;
    font-size: 1rem;
  }
  p {
    margin: 0 0 0.4rem;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 0.85rem;
  }
  a {
    color: var(--accent);
  }
</style>
