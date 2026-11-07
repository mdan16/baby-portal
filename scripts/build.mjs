// poller / migrate / cli を dist/ に1ファイルずつまとめる（SvelteKit は vite build が build/ に出す）
import { build } from 'esbuild';

await build({
  entryPoints: {
    poller: 'src/poller/main.ts',
    migrate: 'src/migrate.ts',
    cli: 'src/cli/main.ts',
  },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  sourcemap: true,
});
