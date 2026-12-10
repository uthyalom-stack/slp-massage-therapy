# SLP Massage Therapy

A lightweight, mobile-first website concept for SLP Massage Therapy, built with Astro and Cloudflare Workers.

## Stack
- Astro 6 + TypeScript
- Cloudflare Workers using the official Astro adapter
- Cloudflare D1 for appointment requests and editable site data
- Remote placeholder photography initially; no R2 dependency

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

## Cloudflare resources
The D1 database `slp-massage-db` has been created in the connected Cloudflare account and is bound as `DB` in `wrangler.jsonc`.

Apply schema changes:
```bash
npm run db:migrate:local
npm run db:migrate:remote
```

The migrations create the initial SLP treatments and add editable categories, selectable treatment styles, add-ons, and booking snapshots. Apply each new migration to the remote D1 database before relying on the updated menu or admin catalog.

## Admin access
The private dashboard is at `/admin`. It includes Overview, Bookings, Categories, Treatments and Add-ons. Create a category first, then add treatments to it; each treatment supports a description, image URL, duration, price and selectable styles. The add-ons section manages optional extras. Changes are stored in D1 and flow to the homepage, treatment menu and booking form. Before deploying a live admin login, set two Worker secrets:
```bash
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
```
Use a unique, strong admin password and a separate random session secret (for example, generate one locally with `openssl rand -hex 32`). Do not commit either value. Admin login remains unavailable until both secrets are configured.

## Booking behavior
Appointment requests are stored in D1 with the chosen treatment style, selected add-ons, price/duration snapshots and requested location. Requests remain pending until SLP confirms them. The form offers WhatsApp as a direct alternative. It does not claim to send automatic WhatsApp or email notifications.

## Demo-content note
The treatment names, options, durations, prices and contact details are based on the supplied SLP promotional artwork. SLP should confirm them before launch. Photography is temporary remote editorial imagery and must be replaced with brand-approved or properly licensed assets before public production use. The SLP wordmark is a text-based placeholder pending the original logo asset.
