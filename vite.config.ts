import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    sveltekit({
      compilerOptions: {
        // ライブラリ以外は runes モードにする
        runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true),
      },
      adapter: adapter(),
    }),
  ],
  // compose（docs/design.md 2.1.1）では、マウントしたソースの変更が通知されないので見に行く
  server: { watch: process.env.DEV_WATCH_POLLING === '1' ? { usePolling: true, interval: 500 } : undefined },
});
