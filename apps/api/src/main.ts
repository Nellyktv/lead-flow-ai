import { start } from './server.js';

try {
  await start();
} catch {
  console.error('API startup failed');
  process.exitCode = 1;
}
