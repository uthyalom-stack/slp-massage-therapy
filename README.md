# SLP Massage Therapy

A lightweight, mobile-first website for SLP Massage Therapy, built with Astro and Cloudflare Workers.

## Stack
- Astro 6 + TypeScript
- Cloudflare Workers (Astro Cloudflare adapter)
- Cloudflare D1 for booking requests and site content
- Static assets for the initial photography; no R2 dependency

## Local development
```bash
npm install
npm run dev
```

## Build and preview
```bash
npm run check
npm run build
npm run preview
```

## Cloudflare setup
1. Create a D1 database named `slp-massage-db`.
2. Add its database ID to `wrangler.jsonc` under the `DB` binding.
3. Apply the schema: `npm run db:migrate:local` locally, or `npm run db:migrate:remote` for the production database.
4. Set `BOOKING_NOTIFY_EMAIL` only if an email provider is added later. The first release sends booking requests to the admin dashboard and offers WhatsApp contact; it does not claim that email or WhatsApp notifications were sent automatically.
5. Set the admin password hash and session secret as Worker secrets before enabling the admin dashboard.

## Demo-content note
Service descriptions and prices are based on the supplied SLP price-list artwork. The business should confirm all details before launch. Photography is temporary licensed/editorial placeholder imagery and must be replaced with approved brand assets before public production use.
