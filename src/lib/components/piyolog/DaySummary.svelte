<script lang="ts">
  // その日の集計（docs/design.md 5.2.4。ホームと同じ整形）
  import type { Today } from '#lib/server/domain/read/home.ts';
  import { duration, ml } from '#lib/format.ts';

  let { summary }: { summary: Today | null } = $props();
</script>

{#if summary}
  <dl>
    <div><dt>授乳</dt><dd>{summary.breastCount}回</dd></div>
    <div><dt>ミルク</dt><dd>{ml(summary.formulaMl)}</dd></div>
    <div><dt>睡眠</dt><dd>{summary.sleepMin === null ? '—' : duration(summary.sleepMin)}</dd></div>
    <div><dt>おしっこ</dt><dd>{summary.peeCount}回</dd></div>
    <div><dt>うんち</dt><dd>{summary.poopCount}回</dd></div>
  </dl>
{/if}

<style>
  dl {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.9rem;
    margin: 0;
    font-size: 0.85rem;
  }
  dl div {
    display: flex;
    gap: 0.3rem;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
  }
</style>
