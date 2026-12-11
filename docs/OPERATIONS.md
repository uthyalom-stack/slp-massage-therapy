# SLP operations and deployment notes

## Appointment settings

The appointment rules are stored in Website settings. The scheduling gate is deliberately off by default so that existing booking behaviour is not unexpectedly restricted before the business hours are confirmed.

1. Set the business timezone (default: `Africa/Lagos`).
2. Set `business_hours_json` using the weekday keys `mon`, `tue`, `wed`, `thu`, `fri`, `sat`, and `sun`.
3. Use `closed: true` for a closed day, or provide 24-hour `open` and `close` values.
4. Save the settings, then enable **Enforce configured appointment hours**.

Example format only — replace these example times with SLP's actual hours before enabling scheduling:

```json
{
  "mon": { "open": "09:00", "close": "18:00" },
  "tue": { "open": "09:00", "close": "18:00" },
  "wed": { "open": "09:00", "close": "18:00" },
  "thu": { "open": "09:00", "close": "18:00" },
  "fri": { "open": "09:00", "close": "18:00" },
  "sat": { "open": "10:00", "close": "16:00" },
  "sun": { "closed": true }
}
```

Other editable rules include minimum booking notice, maximum days ahead, slot interval, post-session buffer and whether a home-service address is required. The server checks active bookings and blocked dates; it does not rely on the browser's availability display alone. Public availability and booking submission use the configured business timezone and apply the appointment buffer to both sides of overlap checks. The final booking insert also performs an atomic conflict guard to prevent two simultaneous requests from claiming the same slot.


## Full upfront payments

The booking checkout supports manual bank transfer, Flutterwave and Paystack. Manual transfer is enabled by default; Flutterwave and Paystack remain disabled until the owner configures the required Worker secrets and enables them in Admin → Website settings → Payments & checkout.

### Manual bank transfer
1. In Admin → Website settings → Payments & checkout, enable manual bank transfer and enter the bank name, account name and 10-digit account number.
2. Set the payment reservation window to 24–48 hours (48 hours by default).
3. Customers choose a service, add-ons, appointment time and payment method, then receive a unique SLP payment code and the exact full amount due.
4. The customer transfers the full amount and uploads a JPG, PNG, WEBP or PDF receipt (maximum 5 MB).
5. The receipt is stored in the private R2 bucket. SLP receives a Telegram notification and verifies the actual bank transaction in /admin/payments.
6. Only the admin verification action marks the manual payment as paid and confirms the booking. A receipt image is not proof of funds received.
7. If a customer does not submit a receipt before the hold expires, the five-minute Worker cron releases the appointment. Submitted receipts remain reserved until reviewed.

### Online gateways
Add these as Cloudflare Worker secrets; never store them in Website settings:
- PAYSTACK_SECRET_KEY
- FLUTTERWAVE_SECRET_KEY
- FLUTTERWAVE_WEBHOOK_HASH

Configure provider webhooks:
- Paystack: https://slp-massage-therapy.chefinsol2.workers.dev/api/webhooks/paystack
- Flutterwave: https://slp-massage-therapy.chefinsol2.workers.dev/api/webhooks/flutterwave

The server initializes checkout and verifies webhook signatures and transaction status, NGN currency, reference and the exact expected amount before marking an appointment paid. Online checkout requires a customer email address. The public checkout only shows an online method when it is enabled in settings and the corresponding secret is present.

### Admin session
The admin session expires after 30 minutes without activity. While the admin workspace is active, it refreshes the signed session automatically; no refresh is sent while the workspace is idle.

## Customer email and reminders

Customer emails are optional and require:

- A Cloudflare Worker secret named `RESEND_API_KEY`.
- A verified sender address entered as `email_from_address` in Website settings.
- Editable subject/body templates in Website settings.

The Worker runs a five-minute scheduled invocation. The reminder lead time is editable as `reminder_hours_before`; set it to `0` to disable reminders. A reminder is recorded on the booking after successful delivery so it is not repeatedly sent.

Do not put provider API keys into ordinary Website settings; keep credentials in Worker secrets.

## Image storage

The upload, listing and delete code uses the optional R2 binding named `MEDIA`. R2 is not currently enabled on the Cloudflare account. After enabling R2 in the Cloudflare Dashboard:

1. Create a bucket named `slp-massage-media`.
2. Add the `MEDIA` R2 binding to the Worker configuration, pointing to that bucket.
3. Deploy the Worker again.
4. Test upload, preview, replacement and deletion from the admin media library.

Until the binding exists, existing image URLs continue to work and upload/media-library endpoints report that R2 is unavailable.

## Database migrations and backups

Before a production migration, export the D1 database and retain the export reference. Apply migrations against the remote database using:

```sh
npx wrangler d1 migrations apply slp-massage-db --remote
```

Cloudflare D1 Time Travel is also available for point-in-time recovery. Keep the database backup/export separate from application deployments and verify the migration table after applying a migration.

## Deployment verification

Cloudflare Workers Builds is connected to the repository and deploys pushes to main. A release is not complete until GitHub CI passes, the D1 migration is applied, the new Worker version receives 100% traffic, and the public booking journey plus authenticated admin operations are checked against production. D1 migrations are applied separately with the Wrangler command above; the application deployment does not replace that step.
