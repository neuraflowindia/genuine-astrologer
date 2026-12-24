/* niches.ts — each reading's own niche in Vinay's wall: its picture (public/img/readings/niche-<slug>-v1-320w|633w, made
   by 0003-generated-assets/00017-reading-niches), its side of the screen on the reading's own page and the colour of
   its painted wall. The reading's planet: lib/planets.ts. */
import type { ReadingSlug } from '../data/site-catalogue.ts';

export interface Niche {
  /** the niche stands on the left of its own page and the words on the right (every second reading) */
  mirror: boolean;
  /** the painted wall behind the letters on the reading's page */
  wall: 'indigo' | 'saffron';
  alt: string;
}

export const NICHES: Record<ReadingSlug, Niche> = {
  'birth-chart': {
    mirror: false, wall: 'indigo',
    alt: 'An unrolled paper scroll with a pen and a pot of blue ink on folded indigo cloth, in a niche painted deep blue',
  },
  'marriage-matching': {
    mirror: true, wall: 'saffron',
    alt: 'Two rolled birth charts tied with blue thread and two gold rings on indigo cloth, in a niche painted pale saffron',
  },
  'career-and-money': {
    mirror: false, wall: 'indigo',
    alt: 'A red cloth account book tied with string, an old brass key on it, on indigo cloth in a niche painted light blue',
  },
  'children-and-family': {
    mirror: true, wall: 'saffron',
    alt: 'A painted wooden top, folded letters tied with red thread and a sprig of tulsi on indigo cloth, in a sand-coloured niche',
  },
  muhurat: {
    mirror: false, wall: 'indigo',
    alt: 'A brass kalash with fresh mango leaves beside a yellow almanac on indigo cloth, in a niche painted deep blue',
  },
  'one-question': {
    mirror: true, wall: 'saffron',
    alt: 'One folded paper and six cowrie shells on indigo cloth, in a niche painted pale saffron',
  },
};

export const nicheBase = (slug: ReadingSlug): string => `/img/readings/niche-${slug}-v1`;
