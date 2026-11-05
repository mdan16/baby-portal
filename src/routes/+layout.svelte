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
    --track: #efe9e2;
    --sleep: #7b8fc7;
    --sleep-ongoing: #4a5fa8;
    --on-sleep: #ffffff;
    --warn-bg: #fbe3e0;
    --warn-text: #8c1d18;
    --caution-bg: #fdf0cf;
    --caution-text: #6b4e00;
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
      --track: #34302d;
      --sleep: #8fa2d9;
      --sleep-ongoing: #b4c3ee;
      --on-sleep: #1c1a18;
      --warn-bg: #5c1f1b;
      --warn-text: #ffdad6;
      --caution-bg: #4d3d0f;
      --caution-text: #fbe6a6;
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
