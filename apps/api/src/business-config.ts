import { fileURLToPath } from 'node:url';
import { loadBusinessConfig } from 'shared';

export const loadStudioConfig = () =>
  loadBusinessConfig(
    fileURLToPath(new URL('../../../config/business.json', import.meta.url)),
  );
