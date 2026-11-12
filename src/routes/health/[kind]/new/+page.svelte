<script lang="ts">
  import { enhance } from '$app/forms';
  import AppHeader from '#lib/components/AppHeader.svelte';
  import RecordForm from '#lib/components/health/RecordForm.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  let sending = $state(false);
</script>

<div class="page">
  <AppHeader user={data.user} />
  <p class="small"><a href="/health?kind={data.kind}{data.showChild ? `&child=${data.child.id}` : ''}">← {data.kindLabel}の一覧</a></p>

  <section class="card">
    <h2>{data.kindLabel}を追加{#if data.showChild}（{data.child.displayName}）{/if}</h2>
    <form
      method="POST"
      use:enhance={() => {
        sending = true;
        return async ({ update }) => {
          await update({ reset: false });
          sending = false;
        };
      }}
    >
      {#key form}
        <RecordForm fields={data.fields} values={form?.values ?? data.values} errors={form?.errors} refs={data.refs} />
      {/key}
      {#if form?.message}<p class="error-text" role="alert">保存できませんでした。入力を確かめてください。</p>{/if}
      <button class="primary" disabled={sending}>保存</button>
    </form>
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
    margin: 0 0 0.8rem;
    font-size: 1rem;
  }
  p {
    margin: 0;
  }
  .small {
    font-size: 0.85rem;
  }
  a {
    color: var(--accent);
  }
  .error-text {
    color: var(--danger);
    margin-bottom: 0.6rem;
  }
</style>
