import 'reflect-metadata';

import { createApp } from './bootstrap';

async function bootstrap() {
  const app = await createApp();
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(`API on http://localhost:${port}/${process.env.API_PREFIX ?? 'api'}`);
}

void bootstrap();
