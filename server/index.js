import { createApp } from './app.js';
import { persist } from './db.js';

const port = Number(process.env.PORT || 3000);

const app = await createApp();

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`SchoolSphere listening on http://0.0.0.0:${port}`);
});

function shutdown() {
  try {
    persist();
  } catch (err) {
    console.error('persist on shutdown failed', err.message);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
