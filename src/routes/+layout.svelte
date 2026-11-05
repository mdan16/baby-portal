<script lang="ts">
  import type { LayoutProps } from './$types';

  let { children }: LayoutProps = $props();
</script>

<svelte:head>
  <title>子育てポータル</title>
</svelte:head>

{@render children()}

<style>
  :global(:root) {
    --bg: #fbf8f4;
    --surface: #ffffff;
    --text: #2b2724;
    --muted: #776f68;
    --accent: #c0573e;
    --accent-text: #ffffff;
    --danger: #b3261e;
    --border: #e7e0d8;
    color-scheme: light dark;
  }
  @media (prefers-color-scheme: dark) {
    :global(:root) {
      --bg: #1c1a18;
      --surface: #262321;
      --text: #f1ece6;
      --muted: #a89f97;
      --accent: #e07a5f;
      --accent-text: #1c1a18;
      --danger: #f2b8b5;
      --border: #3a3633;
    }
  }
  :global(body) {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: system-ui, -apple-system, 'Hiragino Sans', sans-serif;
    line-height: 1.6;
  }
  :global(.auth) {
    max-width: 24rem;
    margin: 0 auto;
    padding: 20vh 1rem 2rem;
    text-align: center;
  }
  :global(button.primary) {
    font: inherit;
    font-size: 1.05rem;
    width: 100%;
    padding: 0.85rem 1rem;
    border: 0;
    border-radius: 0.75rem;
    background: var(--accent);
    color: var(--accent-text);
    cursor: pointer;
  }
  :global(button.primary:disabled) {
    opacity: 0.6;
  }
  :global(.error) {
    color: var(--danger);
  }
</style>
