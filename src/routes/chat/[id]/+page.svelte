<script lang="ts">
  import AppHeader from '#lib/components/AppHeader.svelte';
  import ChatView from '#lib/components/chat/ChatView.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<div class="page">
  <AppHeader user={data.user} />
  <p class="back"><a href="/chat">← 会話の一覧・新しい会話</a></p>
  {#key data.conversation.id}
    <ChatView conversationId={data.conversation.id} initial={data.bubbles} available={data.available} />
  {/key}
</div>

<style>
  .page {
    max-width: 48rem;
    margin: 0 auto;
    padding: 0.75rem 1rem 1rem;
    display: grid;
    grid-template-columns: minmax(0, 1fr); /* 中身の幅で列が画面より広がらないように */
    gap: 1rem;
  }
  .back {
    margin: 0;
    font-size: 0.9rem;
  }
  .back a {
    color: var(--accent);
    text-decoration: none;
  }
</style>
