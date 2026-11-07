<script lang="ts">
  // 直近24時間の睡眠帯（docs/design.md 5.2.2）。横軸は24時間前 → 今
  type Span = { start: Date; end: Date; ongoing: boolean };
  let { spans, now }: { spans: Span[]; now: Date } = $props();

  const W = 1440;
  const H = 28;
  const from = $derived(now.getTime() - 24 * 3_600_000);
  const x = (d: Date) => ((d.getTime() - from) / 60_000 / 1440) * W;

  // JST の 0・6・12・18 時の目盛り
  const ticks = $derived.by(() => {
    const out: { x: number; label: string }[] = [];
    const jstHour = 3_600_000;
    const start = Math.ceil((from + 9 * jstHour) / (6 * jstHour)) * 6 * jstHour - 9 * jstHour;
    for (let t = start; t <= now.getTime(); t += 6 * jstHour) {
      const h = new Date(t + 9 * jstHour).getUTCHours();
      out.push({ x: ((t - from) / 60_000 / 1440) * W, label: `${h}時` });
    }
    return out;
  });
</script>

<figure class="band">
  <svg viewBox="0 0 {W} {H + 18}" preserveAspectRatio="none" role="img" aria-label="直近24時間の睡眠">
    <rect x="0" y="0" width={W} height={H} rx="6" class="track" />
    {#each spans as s, i (i)}
      <rect x={x(s.start)} y="0" width={Math.max(2, x(s.end) - x(s.start))} height={H} class={s.ongoing ? 'sleep ongoing' : 'sleep'} />
    {/each}
    {#each ticks as t (t.x)}
      <line x1={t.x} x2={t.x} y1="0" y2={H} class="tick" />
    {/each}
  </svg>
  <div class="labels" aria-hidden="true">
    {#each ticks as t (t.x)}
      <!-- 端に近い目盛りの文字は「今」や枠と重なるので出さない -->
      {#if t.x > W * 0.04 && t.x < W * 0.92}<span style="left: {(t.x / W) * 100}%">{t.label}</span>{/if}
    {/each}
    <span class="now">今</span>
  </div>
</figure>

<style>
  .band {
    margin: 0;
  }
  svg {
    display: block;
    width: 100%;
    height: 1.75rem;
  }
  .track {
    fill: var(--track);
  }
  .sleep {
    fill: var(--sleep);
  }
  .ongoing {
    fill: var(--sleep-ongoing);
  }
  .tick {
    stroke: var(--surface);
    stroke-width: 3;
    vector-effect: non-scaling-stroke;
  }
  .labels {
    position: relative;
    height: 1.2rem;
    font-size: 0.75rem;
    color: var(--muted);
  }
  .labels span {
    position: absolute;
    transform: translateX(-50%);
    white-space: nowrap;
  }
  .labels .now {
    right: 0;
    transform: none;
  }
</style>
