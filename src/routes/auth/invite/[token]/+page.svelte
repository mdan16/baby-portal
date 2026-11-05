<script lang="ts">
  import { page } from '$app/state';
  import { failureMessage, register } from '#lib/passkey.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  let busy = $state(false);
  let message = $state('');

  async function onRegister() {
    busy = true;
    message = '';
    try {
      await register(page.params.token!);
      location.assign('/');
    } catch (e) {
      message = failureMessage(e);
    } finally {
      busy = false;
    }
  }
</script>

<main class="auth">
  <h1>子育てポータル</h1>
  {#if data.displayName}
    <p>{data.displayName}さんのパスキーを、この端末に登録します。</p>
    <button class="primary" onclick={onRegister} disabled={busy}>パスキーを登録</button>
    {#if message}<p class="error" role="alert">{message}</p>{/if}
  {:else}
    <p class="error">この招待リンクは使えません（期限切れか、使用済みです）。新しいリンクをもらってください。</p>
  {/if}
</main>
