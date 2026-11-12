<script lang="ts">
  import AppHeader from '#lib/components/AppHeader.svelte';
  import { age } from '#lib/format.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const months = $derived(data.birthDate ? age(data.birthDate, new Date()) : null);
</script>

<svelte:head>
  <title>受診用のまとめ（{data.child.displayName}）</title>
</svelte:head>

<div class="page">
  <div class="no-print"><AppHeader user={data.user} /></div>

  <section class="card intro">
    <h1>{data.child.displayName}の健康のまとめ</h1>
    <p class="muted">
      {#if data.birthDate}誕生日 {data.birthDate}{#if months}（{months}）{/if}・{/if}{data.today} 作成
    </p>
    <div class="no-print actions">
      <button class="primary" onclick={() => window.print()}>印刷</button>
      <a href="/health{data.showChild ? `?child=${data.child.id}` : ''}">健康記録に戻る</a>
    </div>
  </section>

  {#each data.sections as sec (sec.title)}
    <section class="card">
      <h2>{sec.title}</h2>
      {#if sec.items.length === 0}
        <p class="muted">なし</p>
      {:else}
        <ul>
          {#each sec.items as item (item.id)}
            <li>
              <strong>{item.title}</strong>
              {#if item.details.length > 0}<span class="detail">{item.details.join('　')}</span>{/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {/each}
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
    break-inside: avoid;
  }
  h1 {
    margin: 0 0 0.3rem;
    font-size: 1.2rem;
  }
  h2 {
    margin: 0 0 0.5rem;
    font-size: 1rem;
  }
  p {
    margin: 0;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  li {
    display: grid;
  }
  .detail {
    font-size: 0.9rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .actions {
    display: flex;
    gap: 1rem;
    align-items: center;
    margin-top: 0.8rem;
  }
  .actions :global(button.primary) {
    width: auto;
  }
  .actions a {
    color: var(--accent);
  }
  .muted {
    color: var(--muted);
  }
  @media print {
    :global(body) {
      background: #fff;
      color: #000;
    }
    .no-print {
      display: none;
    }
    .page {
      max-width: none;
      padding: 0;
      gap: 0.6rem;
    }
    .card {
      background: none;
      border: 0;
      border-bottom: 1px solid #999;
      border-radius: 0;
      padding: 0 0 0.6rem;
    }
    .muted {
      color: #444;
    }
  }
</style>
