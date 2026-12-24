/* planets.ts — the planet each reading is under (readings.json `planet`), by the name of its photograph in
   public/img/planets/ (NASA's public pictures, 0003-generated-assets/00009-planets/). */
export type Globe = 'sun' | 'venus' | 'jupiter' | 'moon' | 'mercury' | 'saturn';

export const PLANET_OF: Record<string, Globe> = {
  'birth-chart': 'sun',
  'marriage-matching': 'venus',
  'career-and-money': 'saturn',
  'children-and-family': 'jupiter',
  muhurat: 'moon',
  'one-question': 'mercury',
};
