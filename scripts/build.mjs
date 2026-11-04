// poller / migrate / cli を dist/ に1ファイルずつまとめる（SvelteKit は M2 で別に build/ へ出す）
import { build } from 'esbuild';
import { cp } from 'node:fs/promises';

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
await cp('drizzle', 'dist/drizzle', { recursive: true });
