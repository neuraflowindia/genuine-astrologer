/* Loaded before the tests (package.json `test`: node --import ./tests/stubs/register.mjs). Astro's virtual module
   `astro:content` exists only inside Astro; for the tests it resolves to ./astro-content.mjs, so files that import it
   (src/lib/site-state.ts, src/content.config.ts) can be run and measured. Test-only. */
import { register } from 'node:module';

register('./hooks.mjs', import.meta.url);
