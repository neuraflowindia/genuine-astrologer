/* A test stand-in for Astro's `astro:content` (see register.mjs). `getCollection(name)` returns the entries of
   src/content/<name>.json as Astro's file() loader does ({ id, data }), or what a test set with `setCollections`.
   `defineCollection` returns its argument, so src/content.config.ts can be imported for its schemas. */
import { readFileSync } from 'node:fs';

const content = new URL('../../src/content/', import.meta.url);
let override = null;

/** Replaces the collections for the following getCollection calls; null goes back to the files. */
export function setCollections(collections) {
  override = collections;
}

export async function getCollection(name) {
  const list = override?.[name] ?? JSON.parse(readFileSync(new URL(`${name}.json`, content), 'utf8'));
  return list.map((data) => ({ id: data.id, collection: name, data }));
}

export function defineCollection(config) {
  return config;
}
