<script lang="ts">
  // ぴよログの記録の1行（docs/design.md 5.2.4）。detail のときは取り込み元と元のデータも出す
  import type { EventRow, Sleep } from '#lib/server/domain/read/piyolog.ts';
  import { duration, eventLabel, eventValue, jstStamp, jstTime } from '#lib/format.ts';

  let { row, detail = false }: { row: EventRow; detail?: boolean } = $props();

  function sleepText(s: Sleep | null): string | null {
    if (!s) return null;
    switch (s.status) {
      case 'closed':
        return s.durationMin === null ? null : duration(s.durationMin);
      case 'ongoing':
        return '睡眠中';
      case 'too_long':
        return '16時間超（記録漏れ？）';
      case 'unpaired':
        return '起きるの記録なし';
      case 'start_unknown':
        return '寝るの記録なし';
    }
  }
  const value = $derived([eventValue(row), sleepText(row.sleep)].filter(Boolean).join('　'));
</script>

<div class="item" class:deleted={row.deletedAt}>
  <div class="line">
    <span class="time">{jstTime(row.at)}</span>
    <span class="type">{eventLabel(row.type)}</span>
    {#if value}<span class="value">{value}</span>{/if}
    {#if detail}
      <span class="badge">{row.source === 'text' ? 'テキスト' : 'フィード'}</span>
      {#if row.deletedAt}<span class="badge">削除済み</span>{/if}
    {/if}
  </div>
  {#if row.memo}<p class="memo">{row.memo}</p>{/if}
  {#if detail}
    <details>
      <summary>元のデータ</summary>
      <dl>
        <div><dt>最初に取り込んだ</dt><dd>{jstStamp(row.firstSeenAt)}</dd></div>
        <div><dt>最後に見た</dt><dd>{jstStamp(row.lastSeenAt)}</dd></div>
        {#if row.contentChangedAt}<div><dt>内容が変わった</dt><dd>{jstStamp(row.contentChangedAt)}</dd></div>{/if}
        {#if row.deletedAt}<div><dt>削除した</dt><dd>{jstStamp(row.deletedAt)}</dd></div>{/if}
      </dl>
      <pre>{JSON.stringify(row.raw, null, 2)}</pre>
    </details>
  {/if}
</div>

<style>
  .item {
    padding: 0.5rem 0;
  }
  .deleted {
    opacity: 0.5;
  }
  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 0.6rem;
  }
  .time {
    min-width: 2.8rem;
    font-variant-numeric: tabular-nums;
    color: var(--muted);
  }
  .type {
    font-weight: 600;
  }
  .badge {
    font-size: 0.72rem;
    padding: 0 0.45rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    color: var(--muted);
  }
  .memo {
    margin: 0.15rem 0 0 3.4rem;
    white-space: pre-wrap;
    font-size: 0.92rem;
  }
  details {
    margin: 0.2rem 0 0 3.4rem;
    font-size: 0.82rem;
    color: var(--muted);
  }
  summary {
    cursor: pointer;
  }
  dl {
    margin: 0.3rem 0;
  }
  dl div {
    display: flex;
    gap: 0.5rem;
  }
  dd {
    margin: 0;
  }
  pre {
    margin: 0;
    padding: 0.5rem;
    overflow-x: auto;
    background: var(--track);
    border-radius: 0.5rem;
    font-size: 0.78rem;
  }
</style>
