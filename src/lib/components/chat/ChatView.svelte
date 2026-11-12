<script lang="ts">
  // 会話の表示と入力（docs/design.md 6.0.4）。新しい会話（id が null）にも、続きにも使う
  import { tick } from 'svelte';
  import { replaceState } from '$app/navigation';
  import type { Bubble } from '#lib/server/chat/view.ts';
  import PendingCard from '#lib/components/health/PendingCard.svelte';
  import type { PendingCard as Card } from '#lib/components/health/types.ts';
  import { parseSse } from '#lib/sse.ts';

  let { conversationId, initial, available }: { conversationId: number | null; initial: Bubble[]; available: boolean } = $props();

  // 最初の値だけを使う。会話が変わったら、親が {#key} で作り直す（サーバー側の描画でも履歴を出すため）
  // svelte-ignore state_referenced_locally
  let id = $state<number | null>(conversationId);
  // svelte-ignore state_referenced_locally
  let bubbles = $state<Bubble[]>([...initial]);
  let input = $state('');
  let busy = $state(false);
  let consult = $state(false);
  let progress = $state('');
  let error = $state('');
  let list: HTMLElement | undefined = $state();

  const PRESETS = [
    { label: '今日のまとめ', text: '今日のまとめを教えて' },
    { label: '今週の睡眠', text: '今週の睡眠の傾向を教えて' },
    { label: '受診を記録', text: '今日の受診のことを記録したい' },
  ];

  async function scrollToEnd() {
    await tick();
    list?.lastElementChild?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }

  async function send(text: string) {
    text = text.trim();
    if (!text || busy) return;
    busy = true;
    error = '';
    progress = '';
    bubbles.push({ role: 'user', text });
    const reply: Bubble = $state({ role: 'assistant', text: '', tools: [], cards: [] });
    bubbles.push(reply);
    input = '';
    const preset = consult ? 'consult' : null;
    consult = false;
    await scrollToEnd();
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ conversationId: id, text, preset }),
      });
      if (!res.ok || !res.body) throw new Error(res.status === 503 ? 'チャットは準備中です。' : 'うまくいきませんでした。もう一度お試しください。');
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const parsed = parseSse(buffer + value);
        buffer = parsed.rest;
        for (const e of parsed.events) {
          const data = e.data as { conversationId?: number; text?: string; label?: string; message?: string; card?: Card | null };
          if (e.type === 'meta' && data.conversationId && id === null) {
            id = data.conversationId;
            replaceState(`/chat/${id}`, {});
          } else if (e.type === 'text') {
            reply.text += data.text ?? '';
            progress = '';
            void scrollToEnd();
          } else if (e.type === 'tool') {
            progress = data.label ?? '';
            reply.tools.push((data.label ?? '').replace(/ています$/, 'ました'));
          } else if (e.type === 'pending') {
            if (data.card) reply.cards.push(data.card);
            void scrollToEnd();
          } else if (e.type === 'error') {
            error = data.message ?? 'うまくいきませんでした。';
          }
        }
      }
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
      progress = '';
      if (!reply.text && reply.cards.length === 0 && !error) error = '返事がありませんでした。もう一度お試しください。';
      if (!reply.text && reply.cards.length === 0) bubbles.splice(bubbles.indexOf(reply), 1);
    }
  }

  function onKeydown(e: KeyboardEvent) {
    // Enter で送信、Shift+Enter で改行（変換中の Enter は送らない）
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void send(input);
    }
  }
</script>

{#if !available}
  <p class="notice">チャットは準備中です（管理者が API キーを設定すると使えます）。</p>
{:else}
  <ol class="bubbles" bind:this={list}>
    {#each bubbles as b, i (i)}
      <li class={b.role}>
        {#if b.role === 'assistant' && b.tools.length > 0}
          <p class="tools">{[...new Set(b.tools)].join('・')}</p>
        {/if}
        {#if b.text}<p class="text">{b.text}</p>{/if}
        {#if b.role === 'assistant'}
          {#each b.cards as c (c.id)}<PendingCard card={c} />{/each}
        {/if}
      </li>
    {/each}
    {#if progress}<li class="progress" aria-live="polite">{progress}…</li>{/if}
  </ol>

  {#if error}<p class="error" role="alert">{error}</p>{/if}

  <form
    class="composer"
    onsubmit={(e) => {
      e.preventDefault();
      void send(input);
    }}
  >
    {#if bubbles.length === 0}
      <div class="presets">
        {#each PRESETS as p (p.label)}
          <button type="button" disabled={busy} onclick={() => send(p.text)}>{p.label}</button>
        {/each}
        <button type="button" class:on={consult} disabled={busy} onclick={() => (consult = !consult)} aria-pressed={consult}>相談する</button>
      </div>
    {:else}
      <div class="presets">
        <button type="button" class:on={consult} disabled={busy} onclick={() => (consult = !consult)} aria-pressed={consult}>相談する</button>
      </div>
    {/if}
    <div class="row">
      <textarea
        bind:value={input}
        onkeydown={onKeydown}
        rows="2"
        maxlength="2000"
        placeholder={consult ? '心配なことを書いてください' : '聞きたいことを書いてください'}
        disabled={busy}
        aria-label="メッセージ"
      ></textarea>
      <button class="primary send" disabled={busy || !input.trim()}>送信</button>
    </div>
    {#if consult}<p class="hint">次の質問は、相談としてくわしく答えます。</p>{/if}
  </form>
{/if}

<style>
  .bubbles {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.75rem;
  }
  li {
    max-width: 85%;
    padding: 0.65rem 0.9rem;
    border-radius: 1rem;
  }
  .user {
    justify-self: end;
    background: var(--accent);
    color: var(--accent-text);
    border-bottom-right-radius: 0.3rem;
  }
  .assistant {
    justify-self: start;
    background: var(--surface);
    border: 1px solid var(--border);
    border-bottom-left-radius: 0.3rem;
  }
  .text {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .tools {
    margin: 0 0 0.3rem;
    font-size: 0.78rem;
    color: var(--muted);
  }
  .progress {
    color: var(--muted);
    font-size: 0.9rem;
  }
  .composer {
    position: sticky;
    bottom: 0;
    background: var(--bg);
    padding: 0.5rem 0 calc(0.5rem + env(safe-area-inset-bottom));
    display: grid;
    gap: 0.5rem;
  }
  .presets {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .presets button {
    font: inherit;
    font-size: 0.9rem;
    padding: 0.4rem 0.8rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
  }
  .presets button.on {
    background: var(--sleep-ongoing);
    color: var(--on-sleep);
    border-color: transparent;
  }
  .row {
    display: flex;
    gap: 0.5rem;
    align-items: end;
  }
  textarea {
    flex: 1;
    font: inherit;
    font-size: 16px; /* iPhone で入力時に拡大しない */
    padding: 0.6rem 0.75rem;
    border-radius: 0.75rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    resize: vertical;
  }
  .send {
    width: auto;
    padding: 0.7rem 1.1rem;
  }
  .hint,
  .notice {
    margin: 0;
    font-size: 0.85rem;
    color: var(--muted);
  }
</style>
