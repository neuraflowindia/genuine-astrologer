/* faq.ts — the Questions page's FAQPage structured data (was written by shared/gen-questions.py into page.json): every
   question drawn on the page, with its answer as plain text (tags removed, entities read, no-break spaces as spaces). */

import type { QuestionView } from '../../lib/site-state.ts';

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };

export function plain(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return ENTITIES[e.toLowerCase()] ?? all;
    })
    .replace(/ /g, ' ')
    .trim();
}

export function faqJsonLd(origin: string, questions: readonly QuestionView[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    url: `${origin}/questions/`,
    inLanguage: 'en-IN',
    mainEntity: questions.map((q) => ({
      '@type': 'Question',
      name: plain(q.question),
      acceptedAnswer: { '@type': 'Answer', text: plain(q.answer) },
    })),
  };
}
