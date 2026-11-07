<script lang="ts">
  import type { Alert } from '#lib/server/domain/read/alerts.ts';
  let { alerts }: { alerts: Alert[] } = $props();
</script>

{#if alerts.length > 0}
  <ul class="alerts" role="status">
    {#each alerts as a (a.code + (a.childId ?? ''))}
      <li class={a.level}>{a.message}</li>
    {/each}
  </ul>
{/if}

<style>
  .alerts {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  li {
    padding: 0.7rem 0.9rem;
    border-radius: 0.75rem;
    font-weight: 600;
  }
  .warn {
    background: var(--warn-bg);
    color: var(--warn-text);
  }
  .caution {
    background: var(--caution-bg);
    color: var(--caution-text);
  }
</style>
