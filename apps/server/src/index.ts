import { buildApp } from './app.js';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';

async function main(): Promise<void> {
  const app = await buildApp();
  let closing = false;
  const shutdown = async (code: number): Promise<void> => {
    if (closing) return;
    closing = true;
    await app.close();
    process.exit(code);
  };
  process.once('SIGINT', () => { void shutdown(130); });
  process.once('SIGTERM', () => { void shutdown(0); });

  await app.listen({ port, host });
  app.log.info({ phase: 'phase2+phase3' }, `Paper Court server ready at http://${host}:${port}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
