import { configFromEnv } from './ai/provider';
import { buildApp } from './app';

const { app } = await buildApp({
  llm: configFromEnv(process.env),
  clientIpHeader: process.env.CLIENT_IP_HEADER?.trim() || (process.env.RENDER ? 'cf-connecting-ip' : undefined), // Render selalu mengisi RENDER
  allowedOrigins: process.env.ALLOWED_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean),
});
await app.listen({ port: Number(process.env.PORT ?? 3001), host: '0.0.0.0' });
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => void app.close().then(() => process.exit(0)));
