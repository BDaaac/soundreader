import { createServer, loadEnv } from 'vite';
import { parseArgs } from 'node:util';
const { values } = parseArgs({
  options: {
    book: { type: 'string' },
    from: { type: 'string', default: '1' },
    to: { type: 'string', default: '200' },
    out: { type: 'string' },
    budget: { type: 'string', default: '150' },
    sections: { type: 'string' },
    'packet-size': { type: 'string', default: '3' },
    'token-budget': { type: 'string', default: '150000' },
    rpm: { type: 'string', default: '5' },
    rpd: { type: 'string', default: '500' },
    tpm: { type: 'string', default: '250000' },
    inspect: { type: 'boolean' },
    reanalyze: { type: 'boolean' },
    'review-notes': { type: 'string' },
    help: { type: 'boolean' },
  },
});
if (values.help || !values.book || !values.out) {
  console.log(
    'npm run analyze:book -- --book <epub> --from 1 --to 200 --out <dir> [--budget 150] [--sections 5,6,7] [--packet-size 3] [--inspect]',
  );
  process.exit(values.help ? 0 : 1);
}
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
});
try {
  const { runBook } = await server.ssrLoadModule(
    '/src/analysis/book-runner.ts',
  );
  await runBook({
    ...values,
    key: loadEnv('development', process.cwd(), '').VITE_GEMINI_API_KEY,
  });
} catch (e) {
  // Never print SDK error objects, request headers or source payloads.
  console.error(JSON.stringify({ errorName: e?.name, code: e?.code }));
  console.error(
    e instanceof Error && e.name === 'RunError'
      ? e.message
      : 'Analysis stopped; inspect the sanitized run-log and resume with the same directory.',
  );
  process.exitCode = 1;
} finally {
  await server.close();
}
