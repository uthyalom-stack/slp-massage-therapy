# SLP Massage Therapy

A lightweight, mobile-first website concept for SLP Massage Therapy, built with Astro and Cloudflare Workers.

## Stack
- Astro 6 + TypeScript
- Cloudflare Workers using the official Astro adapter
- Cloudflare D1 for appointment requests and editable site data
- Cloudflare R2 media bucket (`slp-massage-media`) bound to the Worker; brand-approved photography still needs to replace temporary editorial images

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

The migrations create the initial SLP services and add editable categories, selectable service styles, add-ons, and booking snapshots. Apply each new migration to the remote D1 database before relying on the updated menu or admin catalog.

## Admin access
The private dashboard is at `/admin`. It includes Overview, Bookings, Customers, Availability, Categories, Services, Add-ons, Testimonials, Media and Website settings. Create a category first, then add services to it; each service supports a description, image, duration, price and selectable styles. The add-ons section manages optional extras. Changes are stored in D1 and flow to the homepage, services menu and booking form. Uploaded media is stored in the bound R2 bucket. Before deploying a live admin login, set two Worker secrets:
```bash
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
```
Use a unique, strong admin password and a separate random session secret (for example, generate one locally with `openssl rand -hex 32`). Do not commit either value. Admin login remains unavailable until both secrets are configured.

## Booking behavior
Appointment requests are stored in D1 with the chosen treatment style, selected add-ons, price/duration snapshots and requested location. Requests remain pending until SLP confirms them. The form offers WhatsApp as a direct alternative. Telegram booking alerts require the bot and chat ID to be configured. Customer email and reminders require a verified Resend sender and the `RESEND_API_KEY` Worker secret.

## Demo-content note
The treatment names, options, durations, prices and contact details are based on the supplied SLP promotional artwork. SLP should confirm them before launch. Photography is temporary remote editorial imagery and must be replaced with brand-approved or properly licensed assets before public production use. The SLP wordmark is a text-based placeholder pending the original logo asset. The optional 18+ creator section is separate from massage booking and should only be enabled after the owner approves and supplies verified external profile links.
