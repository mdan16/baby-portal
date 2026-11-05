<script lang="ts">
  import { failureMessage, login } from '#lib/passkey.ts';

  let busy = $state(false);
  let message = $state('');

  async function onLogin() {
    busy = true;
    message = '';
    try {
      await login();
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
  <button class="primary" onclick={onLogin} disabled={busy}>パスキーでログイン</button>
  {#if message}<p class="error" role="alert">{message}</p>{/if}
</main>
