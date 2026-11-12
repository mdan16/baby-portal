<script lang="ts">
  // 共通のヘッダー（docs/design.md 6.0.4）
  import { page } from '$app/state';

  let { user }: { user: { displayName: string } | null } = $props();
  const links = [
    { href: '/', label: 'ホーム' },
    { href: '/timeline', label: '記録' },
    { href: '/health', label: '健康' },
    { href: '/chat', label: 'チャット' },
    { href: '/settings', label: '設定' },
  ];
  // ぴよログの記録の一覧（/piyolog）も「記録」の中とする
  const current = (href: string) =>
    href === '/'
      ? page.url.pathname === '/'
      : page.url.pathname.startsWith(href) || (href === '/timeline' && page.url.pathname.startsWith('/piyolog'));
</script>

<header class="top">
  <nav>
    {#each links as l (l.href)}
      <a href={l.href} aria-current={current(l.href) ? 'page' : undefined}>{l.label}</a>
    {/each}
  </nav>
  <div class="me">
    {#if user}<span>{user.displayName}</span>{/if}
    <form method="POST" action="/auth/logout"><button class="link">ログアウト</button></form>
  </div>
</header>

<style>
  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem 0.75rem;
  }
  nav {
    display: flex;
    gap: 0.15rem;
  }
  nav a {
    white-space: nowrap;
    padding: 0.35rem 0.6rem;
    border-radius: 999px;
    color: var(--muted);
    text-decoration: none;
    font-weight: 600;
  }
  nav a[aria-current='page'] {
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border);
  }
  .me {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    font-size: 0.9rem;
    color: var(--muted);
  }
  .me span,
  .link {
    white-space: nowrap;
  }
  .me form {
    margin: 0;
  }
  .link {
    font: inherit;
    background: none;
    border: 0;
    padding: 0;
    color: var(--accent);
    cursor: pointer;
  }
</style>
