/* content.config.ts — the website's prose (chunk 04 plan §3).
   readings   src/content/readings.json: the words and art direction of the six readings, prose only. Whether a reading
              is on, its fee, its length and its ways to talk live in the booking system's settings, read through the public read (src/lib/settings-source.ts),
              and are joined in by src/lib/site-state.ts. Each reading names its review (`review_id`, a review of the
              settings document) and its questions (`question_ids`, the questions collection) by id; nothing is copied.
   questions  src/content/questions.json: the one question bank (Home, Readings, the reading pages, Questions). Each
              answer may have `variants` per switch (§0.13); null hides the question while that switch is off.
   Values may contain HTML (`&nbsp;`, `<span lang="hi">`, links); draw them with set:html. */

import { defineCollection } from 'astro:content';
import { file } from 'astro/loaders';
import { z } from 'astro/zod';
import { READING_SLUGS } from './data/site-catalogue.ts';

const motif = z.enum(['saptarishi', 'breeze', 'moons', 'starline']);

const readings = defineCollection({
  loader: file('src/content/readings.json'),
  schema: z
    .object({
      id: z.enum(READING_SLUGS),
      name: z.string().min(1),
      name_plain: z.string().min(1),
      title: z.string().min(1),
      description: z.string().min(1),
      reading_name: z.string().min(1),
      hindi: z.string().min(1),
      line: z.string().min(1),
      card: z.string().min(1),
      question: z.string().min(1),
      lede: z.string().min(1),
      languages: z.string().min(1),
      planet: z
        .object({
          name: z.string(),
          hindi: z.string(),
          colour: z.string(),
          css: z.string(),
          token: z.string(),
          position: z.string(),
          house_note: z.string(),
          caption: z.string(),
          caption_html: z.string(),
          label_html: z.string(),
        })
        .strict(),
      covers: z.array(z.object({ title: z.string(), line: z.string() }).strict()).min(1),
      send: z
        .array(z.object({ icon: z.string(), label: z.string(), variants: z.record(z.string(), z.string().nullable()).optional() }).strict())
        .min(1),
      send_note: z.string(),
      picture: z.object({ base: z.string(), alt: z.string(), width: z.number().int(), height: z.number().int() }).strict(),
      review_id: z.string().min(1),
      question_ids: z.array(z.string().min(1)),
      motif_first: motif,
      motif_send: motif,
      motif_review: motif,
      motif_questions: motif,
      mirror: z.boolean(),
      /** the first screen's arrangement, three compositions with a variant each: orbit = the picture right in its card
         with the full ring (orbit-left: the picture on the left); band = the picture as a wide band, the title on its wall
         (band-open: the open sky first, the words centred below it); half = the picture left, a half-ring under it
         (half-right: the picture on the right) */
      first_screen: z.enum(['orbit', 'orbit-left', 'band', 'band-open', 'half', 'half-right']),
      night: z.object({ sky: z.enum(['a', 'b', 'c', 'd']), glow: z.string(), dawn: z.string(), stars: z.string(), seed: z.string(), area: z.string() }).strict(),
      og_image: z.string().startsWith('/img/'),
    })
    .strict(),
});

const questions = defineCollection({
  loader: file('src/content/questions.json'),
  schema: z
    .object({
      id: z.string().regex(/^q-[a-z0-9-]+$/),
      group: z.enum(['before', 'reading', 'after', 'payment']),
      question: z.string().min(1),
      answer: z.string().min(1),
      variants: z.record(z.string(), z.string().nullable()),
      shown_on: z.array(z.string().min(1)).min(1),
      invented: z.boolean(),
    })
    .strict(),
});

export const collections = { readings, questions };
