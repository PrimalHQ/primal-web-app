import { readServerOverride } from './lib/serverOverrides';

// A custom upload server is used only if it is well-formed; the app shows a banner while one is in use.
export let uploadServer = readServerOverride('uploadServer') ||
  import.meta.env.PRIMAL_UPLOAD_URL;
