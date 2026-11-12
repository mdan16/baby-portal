<script lang="ts">
  // 週の帯（docs/design.md 5.2.5）。スマホの幅でも7日が1行に収まるよう、数字だけを出す
  import type { WeekDay } from '#lib/server/domain/read/timeline.ts';

  let {
    week,
    date,
    prevWeek,
    nextWeek,
    href,
  }: { week: WeekDay[]; date: string; prevWeek: string | null; nextWeek: string | null; href: (day: string) => string } = $props();

  const dow = (d: string) => '日月火水木金土'[new Date(`${d}T00:00:00Z`).getUTCDay()];
  const hours = (min: number | null) => (min === null ? '—' : (min / 60).toFixed(1));
</script>

<section class="strip" aria-label="週">
  {#if prevWeek}<a class="nav" href={href(prevWeek)} aria-label="前の週">‹</a>{:else}<span class="nav"></span>{/if}
  <ol>
    {#each week as w (w.day)}
      <li class:current={w.day === date} class:out={!w.inRange}>
        {#if w.inRange}
          <a href={href(w.day)} aria-current={w.day === date ? 'date' : undefined}>
            <span class="dow">{dow(w.day)}</span>
            <span class="d">{Number(w.day.slice(8))}</span>
            <span class="n">{w.summary?.feedingCount ?? 0}</span>
            <span class="n">{hours(w.summary?.sleepMin ?? null)}</span>
            <span class="dot">{w.hasHealth ? '●' : ''}</span>
          </a>
        {:else}
          <span class="cell">
            <span class="dow">{dow(w.day)}</span>
            <span class="d">{Number(w.day.slice(8))}</span>
          </span>
        {/if}
      </li>
    {/each}
  </ol>
  {#if nextWeek}<a class="nav" href={href(nextWeek)} aria-label="次の週">›</a>{:else}<span class="nav"></span>{/if}
  <p class="legend">上から 授乳・ミルク（回）・睡眠（時間）・<span class="dotl">●</span>健康記録</p>
</section>

<style>
  .strip {
    display: grid;
    grid-template-columns: 1.4rem 1fr 1.4rem;
    align-items: center;
    gap: 0.2rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 1rem;
    padding: 0.5rem 0.4rem 0.4rem;
  }
  .nav {
    text-align: center;
    font-size: 1.4rem;
    color: var(--accent);
    text-decoration: none;
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 0.15rem;
  }
  li a,
  .cell {
    display: grid;
    justify-items: center;
    padding: 0.25rem 0;
    border-radius: 0.6rem;
    color: inherit;
    text-decoration: none;
    font-variant-numeric: tabular-nums;
    line-height: 1.35;
  }
  .current a {
    background: var(--accent);
    color: var(--accent-text);
  }
  .out {
    opacity: 0.4;
  }
  .dow {
    font-size: 0.7rem;
  }
  .d {
    font-weight: 700;
  }
  .n {
    font-size: 0.75rem;
  }
  .dot,
  .dotl {
    font-size: 0.6rem;
    min-height: 0.8rem;
    color: var(--accent);
  }
  .current .dot {
    color: inherit;
  }
  .legend {
    grid-column: 1 / -1;
    margin: 0.2rem 0 0;
    text-align: center;
    font-size: 0.72rem;
    color: var(--muted);
  }
</style>
