/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** the checked settings for this request (src/middleware.ts; ?off= applied under astro dev only) */
    settings?: import('./lib/settings-source.ts').SiteSettings;
    /** true under astro dev only (src/middleware.ts) */
    dev?: boolean;
    /** under astro dev only: the ?off= keys applied, and those not recognised */
    devOff?: string[];
    devUnknown?: string[];
  }
}
