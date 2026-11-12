<script lang="ts">
  // 確認カード（docs/design.md 6.7.5）。保存・修正・取り消し
  import RecordForm from './RecordForm.svelte';
  import type { PendingCard } from './types.ts';

  let { card: initial }: { card: PendingCard } = $props();

  // 最初の値から始め、API の結果で置き換える
  // svelte-ignore state_referenced_locally
  let card = $state(initial);
  let editing = $state(false);
  let busy = $state(false);
  let message = $state('');
  let errors = $state<Record<string, string>>({});
  let formValues = $state<Record<string, string> | null>(null);

  const verb = $derived(card.action === 'create' ? '記録' : '訂正');

  async function post(path: string, body: object) {
    busy = true;
    message = '';
    try {
      const res = await fetch(`/api/pending/${card.id}/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { card?: PendingCard; message?: string; errors?: Record<string, string> };
      if (data.card) card = data.card;
      errors = data.errors ?? {};
      if (!res.ok) message = data.message ?? 'うまくいきませんでした。もう一度お試しください。';
      else editing = false;
    } catch {
      message = '接続できませんでした。もう一度お試しください。';
    } finally {
      busy = false;
    }
  }

  function submitEdit(e: SubmitEvent) {
    e.preventDefault();
    const values = Object.fromEntries([...new FormData(e.currentTarget as HTMLFormElement)].map(([k, v]) => [k, String(v)]));
    formValues = values;
    void post('confirm', { values });
  }
</script>

<div class="pcard" class:done={card.status !== 'pending'}>
  <p class="title">
    {card.status === 'pending' ? `${card.kindLabel}を${verb}しますか？` : `${card.kindLabel}の${verb}`}
    {#if card.childName}<span class="muted">（{card.childName}）</span>{/if}
  </p>

  {#if editing}
    <form onsubmit={submitEdit}>
      {#key errors}
        <RecordForm fields={card.fields} values={formValues ?? card.values} {errors} refs={card.refs} />
      {/key}
      <div class="actions">
        <button class="ok" disabled={busy}>この内容で保存</button>
        <button type="button" class="plain" disabled={busy} onclick={() => (editing = false)}>戻る</button>
      </div>
    </form>
  {:else}
    <dl>
      {#each card.rows as r (r.label)}
        <dt>{r.label}</dt>
        <dd>{#if r.before !== undefined}<span class="muted">{r.before} → </span>{/if}{r.value}</dd>
      {/each}
      {#if card.reason}<dt>理由</dt><dd>{card.reason}</dd>{/if}
    </dl>
    {#if card.status === 'pending'}
      <div class="actions">
        <button class="ok" disabled={busy} onclick={() => post('confirm', {})}>保存</button>
        <button class="plain" disabled={busy} onclick={() => (editing = true)}>修正</button>
        <button class="plain" disabled={busy} onclick={() => post('cancel', {})}>取り消し</button>
      </div>
    {:else if card.status === 'confirmed'}
      <p class="result">
        {card.edited ? '修正して保存しました' : '保存しました'}
        {#if card.recordId}<a href="/health/{card.kind}/{card.recordId}">記録を見る</a>{/if}
      </p>
    {:else}
      <p class="result muted">取り消しました</p>
    {/if}
  {/if}
  {#if message}<p class="error-text" role="alert">{message}</p>{/if}
</div>

<style>
  .pcard {
    border: 1px solid var(--accent);
    border-radius: 0.8rem;
    padding: 0.7rem 0.9rem;
    background: var(--bg);
    color: var(--text);
    margin-top: 0.5rem;
  }
  .pcard.done {
    border-color: var(--border);
  }
  .title {
    margin: 0 0 0.4rem;
    font-weight: 700;
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.2rem 0.8rem;
    margin: 0 0 0.6rem;
    font-size: 0.92rem;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  button {
    font: inherit;
    font-size: 0.95rem;
    padding: 0.5rem 0.9rem;
    border-radius: 0.65rem;
    cursor: pointer;
  }
  .ok {
    border: 0;
    background: var(--accent);
    color: var(--accent-text);
    font-weight: 600;
  }
  .plain {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
  }
  button:disabled {
    opacity: 0.6;
  }
  .result {
    margin: 0;
    font-size: 0.92rem;
  }
  .result a {
    color: var(--accent);
    margin-left: 0.5rem;
  }
  .muted {
    color: var(--muted);
    font-weight: 400;
  }
  .error-text {
    margin: 0.5rem 0 0;
    color: var(--danger);
    font-size: 0.9rem;
  }
</style>
