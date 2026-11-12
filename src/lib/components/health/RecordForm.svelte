<script lang="ts">
  // 種類の定義から作る記録のフォーム（docs/design.md 6.7.2）
  import type { Field, RefOption } from './types.ts';

  let {
    fields,
    values,
    errors = {},
    refs = {},
  }: {
    fields: readonly Field[];
    values: Record<string, string>;
    errors?: Record<string, string>;
    refs?: Record<string, RefOption[]>;
  } = $props();
</script>

{#each fields as f (f.key)}
  <label class="field">
    <span class="label">{f.label}{#if f.required}<span class="req">（必須）</span>{/if}</span>
    {#if f.type === 'longtext'}
      <textarea name={f.key} rows="3" maxlength="2000" value={values[f.key]}></textarea>
    {:else if f.type === 'enum'}
      <select name={f.key} value={values[f.key]}>
        <option value="">—</option>
        {#each f.options ?? [] as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
      </select>
    {:else if f.type === 'ref'}
      <select name={f.key} value={values[f.key]}>
        <option value="">—</option>
        {#each refs[f.key] ?? [] as o (o.id)}<option value={String(o.id)}>{o.label}</option>{/each}
      </select>
    {:else if f.type === 'date'}
      <input type="date" name={f.key} value={values[f.key]} required={f.required} />
    {:else if f.type === 'int'}
      <input type="number" name={f.key} min="1" max="99" inputmode="numeric" value={values[f.key]} />
    {:else}
      <input
        type="text"
        name={f.key}
        maxlength={f.type === 'tags' ? undefined : 2000}
        placeholder={f.type === 'tags' ? '「、」で区切る' : undefined}
        required={f.required}
        value={values[f.key]}
      />
    {/if}
    {#if errors[f.key]}<span class="error-text" role="alert">{errors[f.key]}</span>{/if}
  </label>
{/each}

<style>
  .field {
    display: grid;
    gap: 0.25rem;
    margin-bottom: 0.8rem;
  }
  .label {
    font-size: 0.9rem;
    font-weight: 600;
  }
  .req {
    color: var(--muted);
    font-weight: 400;
    font-size: 0.8rem;
  }
  input,
  select,
  textarea {
    font: inherit;
    font-size: 1rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 0.6rem;
    background: var(--bg);
    color: var(--text);
    width: 100%;
    box-sizing: border-box;
  }
  .error-text {
    color: var(--danger);
    font-size: 0.85rem;
  }
</style>
