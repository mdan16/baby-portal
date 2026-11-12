<script lang="ts">
  // タイムラインの健康記録の1行（docs/design.md 5.2.5）。押すと詳細へ
  import type { HealthItem } from '#lib/server/domain/read/timeline.ts';

  let { item }: { item: HealthItem } = $props();
</script>

<a class="item" href="/health/{item.kind}/{item.id}">
  <span class="tag">{item.tag}</span>
  <span class="body">
    <span class="title">{item.title}</span>
    {#if item.detail}<span class="detail">{item.detail}</span>{/if}
  </span>
</a>

<style>
  .item {
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
    padding: 0.5rem 0;
    color: inherit;
    text-decoration: none;
  }
  .tag {
    flex: none;
    width: 4.6rem;
    box-sizing: border-box;
    font-size: 0.72rem;
    padding: 0 0.45rem;
    border-radius: 999px;
    background: var(--caution-bg);
    color: var(--caution-text);
    text-align: center;
    white-space: nowrap;
  }
  .body {
    display: grid;
  }
  .title {
    font-weight: 600;
    white-space: pre-wrap;
  }
  .detail {
    font-size: 0.88rem;
    color: var(--muted);
    white-space: pre-wrap;
  }
</style>
