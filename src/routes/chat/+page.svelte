<script lang="ts">
  import AppHeader from '#lib/components/AppHeader.svelte';
  import ChatView from '#lib/components/chat/ChatView.svelte';
  import { jstDateTime } from '#lib/format.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const now = new Date();
</script>

<div class="page">
  <AppHeader user={data.user} />
  <ChatView conversationId={null} initial={[]} available={data.available} />
  {#if data.conversations.length > 0}
    <section>
      <h2>これまでの会話</h2>
      <ul>
        {#each data.conversations as c (c.id)}
          <li><a href="/chat/{c.id}">{c.title}</a><span>{jstDateTime(c.updatedAt, now)}</span></li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  .page {
    max-width: 48rem;
    margin: 0 auto;
    padding: 0.75rem 1rem 1rem;
    display: grid;
    grid-template-columns: minmax(0, 1fr); /* 長い題名などで列が画面より広がらないように */
    gap: 1rem;
  }
  h2 {
    font-size: 0.9rem;
    color: var(--muted);
    margin: 0.5rem 0;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.25rem;
  }
  li {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.55rem 0.2rem;
    border-bottom: 1px solid var(--border);
  }
  a {
    color: var(--text);
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  span {
    color: var(--muted);
    font-size: 0.85rem;
    flex: none;
  }
</style>
