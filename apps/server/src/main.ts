import { configFromEnv } from './ai/provider';
import { buildApp } from './app';

const { app } = await buildApp({
  llm: configFromEnv(process.env),
  trustProxy: process.env.TRUST_PROXY === '1',
  allowedOrigins: process.env.ALLOWED_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean),
});
await app.listen({ port: Number(process.env.PORT ?? 3001), host: '0.0.0.0' });
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => void app.close().then(() => process.exit(0)));
