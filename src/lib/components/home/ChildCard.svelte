<script lang="ts">
  import type { ChildHome } from '#lib/server/domain/read/home.ts';
  import { age, breastSides, duration, elapsed, jstDateTime, ml } from '#lib/format.ts';
  import SleepBand from './SleepBand.svelte';

  let { home, now, clock }: { home: ChildHome; now: Date; clock: Date } = $props();
  const months = $derived(home.child.birthDate ? age(home.child.birthDate, clock) : null);
  const t = $derived(home.today);
</script>

<section class="card">
  <header>
    <h2>{home.child.displayName}</h2>
    {#if months}<span class="muted">{months}</span>{/if}
  </header>

  {#if home.sleepingSince}
    <p class="status sleeping">睡眠中（{duration((clock.getTime() - home.sleepingSince.getTime()) / 60_000)}）</p>
  {/if}

  <div class="last">
    <div>
      <span class="label">前回のミルク</span>
      {#if home.lastFormula}
        <strong>{elapsed(home.lastFormula.at, clock)}</strong>
        <span class="muted">
          {[jstDateTime(home.lastFormula.at, clock), home.lastFormula.ml === null ? null : ml(home.lastFormula.ml)]
            .filter(Boolean)
            .join('・')}
        </span>
      {:else}
        <strong>—</strong>
      {/if}
    </div>
    <div>
      <span class="label">前回の母乳</span>
      {#if home.lastBreast}
        <strong>{elapsed(home.lastBreast.at, clock)}</strong>
        <span class="muted">
          {[jstDateTime(home.lastBreast.at, clock), breastSides(home.lastBreast.leftSec, home.lastBreast.rightSec)]
            .filter(Boolean)
            .join('・')}
        </span>
      {:else}
        <strong>—</strong>
      {/if}
    </div>
  </div>

  <dl class="today">
    <div><dt>授乳</dt><dd>{t.breastCount}回</dd></div>
    <div><dt>ミルク</dt><dd>{ml(t.formulaMl)}</dd></div>
    <div><dt>おしっこ</dt><dd>{t.peeCount}回</dd></div>
    <div><dt>うんち</dt><dd>{t.poopCount}回</dd></div>
    <div><dt>睡眠</dt><dd>{t.sleepMin === null ? '—' : duration(t.sleepMin)}</dd></div>
  </dl>

  {#if home.medications.length > 0}
    <h3>服薬中の薬</h3>
    <ul class="meds">
      {#each home.medications as m (m.id)}
        <li><a href="/health/medication/{m.id}">{m.name}</a>{#if m.dosageNote}<span class="muted small">{m.dosageNote}</span>{/if}</li>
      {/each}
    </ul>
  {/if}

  <h3>直近24時間の睡眠</h3>
  <SleepBand spans={home.sleepBand} {now} />

  <p class="muted small">
    前回のおしっこ：{home.lastPee ? `${jstDateTime(home.lastPee, clock)}（${elapsed(home.lastPee, clock)}）` : '—'}<br />
    前回のうんち：{home.lastPoop ? `${jstDateTime(home.lastPoop, clock)}（${elapsed(home.lastPoop, clock)}）` : '—'}
  </p>
</section>

<style>
  .meds {
    list-style: none;
    margin: 0 0 0.8rem;
    padding: 0;
    display: grid;
    gap: 0.3rem;
  }
  .meds li {
    display: grid;
  }
  .meds a {
    color: inherit;
    font-weight: 600;
  }
  .card {
    container-type: inline-size;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 1rem;
    padding: 1rem 1.1rem;
  }
  header {
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
  }
  h2 {
    margin: 0;
    font-size: 1.2rem;
  }
  h3 {
    margin: 1rem 0 0.4rem;
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--muted);
  }
  .status.sleeping {
    margin: 0.5rem 0 0;
    padding: 0.3rem 0.7rem;
    display: inline-block;
    border-radius: 999px;
    background: var(--sleep-ongoing);
    color: var(--on-sleep);
    font-weight: 600;
  }
  .last {
    margin: 0.9rem 0;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.8rem;
  }
  .last > div {
    display: grid;
    align-content: start;
    gap: 0.1rem;
  }
  .last .label {
    font-size: 0.85rem;
    color: var(--muted);
  }
  .last strong {
    /* 2列で「10時間23分前」が折り返さない大きさ */
    font-size: clamp(1.2rem, 5.5cqi, 2rem);
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
  }
  .today {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 0.4rem;
    margin: 0;
  }
  .today div {
    background: var(--bg);
    border-radius: 0.6rem;
    padding: 0.4rem 0.2rem;
    text-align: center;
  }
  dt {
    font-size: 0.72rem;
    color: var(--muted);
  }
  dd {
    margin: 0;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 0.85rem;
    margin: 0.6rem 0 0;
  }
</style>
