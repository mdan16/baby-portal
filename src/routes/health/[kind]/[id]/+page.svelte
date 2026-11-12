<script lang="ts">
  import { enhance } from '$app/forms';
  import AppHeader from '#lib/components/AppHeader.svelte';
  import RecordForm from '#lib/components/health/RecordForm.svelte';
  import { jstDateTime } from '#lib/format.ts';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  // フォームの結果（失敗のときは入力した値と項目ごとの理由が付く）
  type Result = { message?: string; saved?: boolean; values?: Record<string, string>; errors?: Record<string, string> };
  const result = $derived(form as Result | null);
  let editing = $state(false);
  let sending = $state(false);
  const now = new Date();
  const OP = { create: '作成', update: '訂正', delete: '削除' } as const;
  const listHref = $derived(`/health?kind=${data.kind}${data.showChild && data.child ? `&child=${data.child.id}` : ''}`);

  const submit = () => {
    sending = true;
    return async ({ result, update }: { result: { type: string }; update: (o?: { reset?: boolean }) => Promise<void> }) => {
      await update({ reset: false });
      sending = false;
      if (result.type === 'success') editing = false;
    };
  };
</script>

<div class="page">
  <AppHeader user={data.user} />
  <p class="small"><a href={listHref}>← {data.kindLabel}の一覧</a></p>

  {#if result?.message}<p class="notice" role="status">{result.message}</p>{/if}
  {#if result?.saved}<p class="notice" role="status">保存しました</p>{/if}

  <section class="card">
    <div class="head">
      <h2>{data.kindLabel}{#if data.showChild && data.child}（{data.child.displayName}）{/if}</h2>
      {#if data.fromChat}<span class="muted small">チャットから</span>{/if}
    </div>
    {#if data.deleted}
      <p class="muted">この記録は削除済みです。</p>
    {:else if !editing}
      <dl>
        {#each data.view as v (v.label)}
          <dt>{v.label}</dt>
          <dd>{v.value}</dd>
        {/each}
      </dl>
      <div class="actions">
        <button class="primary" onclick={() => (editing = true)}>訂正する</button>
        <form
          method="POST"
          action="?/delete"
          use:enhance={({ cancel }) => {
            if (!confirm('この記録を削除しますか？ 訂正の履歴は残ります。')) return cancel();
            return submit();
          }}
        >
          <input type="hidden" name="_version" value={data.version} />
          <button class="danger" disabled={sending}>削除</button>
        </form>
      </div>
    {:else}
      <form method="POST" action="?/update" use:enhance={submit}>
        <input type="hidden" name="_version" value={data.version} />
        {#key [form, data.version]}
          <RecordForm
            fields={data.fields}
            values={result?.values ?? data.values}
            errors={result?.errors}
            refs={data.refs}
          />
        {/key}
        <label class="field">
          <span class="label">訂正の理由（任意）</span>
          <input type="text" name="_reason" maxlength="200" placeholder="例：病院名の間違い" />
        </label>
        <div class="actions">
          <button class="primary" disabled={sending}>保存</button>
          <button type="button" class="secondary" onclick={() => (editing = false)}>やめる</button>
        </div>
      </form>
    {/if}
  </section>

  <section class="card">
    <h2>訂正の履歴</h2>
    <ol class="history">
      {#each data.history.toReversed() as h (h.version)}
        <li>
          <span class="small"><strong>{OP[h.op]}</strong>・{h.changedBy}・{jstDateTime(h.changedAt, now)}</span>
          {#if h.reason}<span class="small">理由：{h.reason}</span>{/if}
          {#if h.op === 'update'}
            {#each h.changes as c (c.label)}<span class="small muted">{c.label}：{c.from} → {c.to}</span>{/each}
          {/if}
        </li>
      {/each}
    </ol>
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
  .head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 0.6rem;
  }
  h2 {
    margin: 0 0 0.6rem;
    font-size: 1rem;
  }
  .head h2 {
    margin: 0;
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.35rem 1rem;
    margin: 0 0 1rem;
  }
  dt {
    color: var(--muted);
    font-size: 0.9rem;
  }
  dd {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .actions {
    display: flex;
    gap: 0.6rem;
    align-items: center;
  }
  .actions form {
    margin: 0;
  }
  .actions :global(button.primary) {
    width: auto;
  }
  .secondary,
  .danger {
    font: inherit;
    padding: 0.75rem 1rem;
    border-radius: 0.75rem;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--text);
    cursor: pointer;
  }
  .danger {
    color: var(--danger);
  }
  .field {
    display: grid;
    gap: 0.25rem;
    margin-bottom: 0.8rem;
  }
  .label {
    font-size: 0.9rem;
    font-weight: 600;
  }
  .field input {
    font: inherit;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 0.6rem;
    background: var(--bg);
    color: var(--text);
  }
  .history {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.6rem;
  }
  .history li {
    display: grid;
  }
  .notice {
    margin: 0;
    padding: 0.6rem 0.9rem;
    border-radius: 0.75rem;
    background: var(--caution-bg);
    color: var(--caution-text);
  }
  p {
    margin: 0;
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
