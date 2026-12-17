/* Module resolution hook for the tests (see register.mjs): `astro:content` → ./astro-content.mjs. */
const STUBS = { 'astro:content': new URL('./astro-content.mjs', import.meta.url).href };

export async function resolve(specifier, context, next) {
  if (Object.hasOwn(STUBS, specifier)) return { url: STUBS[specifier], shortCircuit: true };
  return next(specifier, context);
}
