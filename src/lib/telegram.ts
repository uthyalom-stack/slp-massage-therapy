export interface TelegramBookingNotice {
  customerName: string;
  phone: string;
  email: string;
  serviceName: string;
  option: string;
  addons: string[];
  servicePrice: number;
  addonTotal: number;
  date: string;
  time: string;
  location: string;
  address: string;
  notes: string;
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

async function encryptionKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptTelegramToken(token: string, sessionSecret: string): Promise<string> {
  if (!sessionSecret) throw new Error("SESSION_SECRET is required to protect the Telegram bot token.");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await encryptionKey(sessionSecret), new TextEncoder().encode(token));
  return "v1." + toBase64(iv) + "." + toBase64(new Uint8Array(encrypted));
}

async function decryptTelegramToken(value: string, sessionSecret: string): Promise<string> {
  const [version, iv, ciphertext] = value.split(".");
  if (version !== "v1" || !iv || !ciphertext || !sessionSecret) throw new Error("Telegram credentials cannot be decrypted.");
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) }, await encryptionKey(sessionSecret), fromBase64(ciphertext));
  return new TextDecoder().decode(decrypted);
}

export async function sendTelegramMessage(db: D1Database, sessionSecret: string, text: string): Promise<boolean> {
  const rows = await db.prepare("SELECT key, value FROM site_settings WHERE key IN ('telegram_bot_token_encrypted','telegram_chat_id')").all<{key:string;value:string}>();
  const values = Object.fromEntries(rows.results.map((row) => [row.key, row.value]));
  if (!values.telegram_bot_token_encrypted || !values.telegram_chat_id || !sessionSecret) return false;
  const token = await decryptTelegramToken(values.telegram_bot_token_encrypted, sessionSecret);
  const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: values.telegram_chat_id, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(6000)
  });
  if (!response.ok) throw new Error("Telegram delivery returned HTTP " + response.status);
  const result = await response.json() as { ok?: boolean };
  return result.ok === true;
}

const plain = (value: string) => value.trim() || "Not provided";
const naira = (value: number) => "₦" + Math.max(0, Number(value) || 0).toLocaleString("en-NG");

export async function notifyTelegramBooking(db: D1Database, sessionSecret: string, booking: TelegramBookingNotice): Promise<void> {
  const total = booking.servicePrice + booking.addonTotal;
  const text = [
    "NEW SLP BOOKING REQUEST",
    "",
    "Customer: " + plain(booking.customerName),
    "Phone: " + plain(booking.phone),
    "Email: " + plain(booking.email),
    "",
    "Service: " + plain(booking.serviceName),
    "Preferred style: " + plain(booking.option),
    "Add-ons: " + (booking.addons.length ? booking.addons.join(", ") : "None"),
    "Service price: " + naira(booking.servicePrice),
    "Add-ons total: " + naira(booking.addonTotal),
    "Estimated total: " + naira(total),
    "",
    "Preferred date: " + plain(booking.date),
    "Preferred time: " + plain(booking.time),
    "Location: " + plain(booking.location),
    "Address: " + plain(booking.address),
    "Notes: " + plain(booking.notes),
    "",
    "Status: Pending confirmation",
    "Open admin: " + "https://slp-massage-therapy.chefinsol2.workers.dev/admin"
  ].join("\n");
  try {
    await sendTelegramMessage(db, sessionSecret, text);
  } catch (error) {
    console.error("SLP Telegram booking notification failed:", error instanceof Error ? error.message : "Unknown delivery error");
  }
}


export async function notifyTelegramPaymentSubmission(db:D1Database,sessionSecret:string,payment:{code:string;customerName:string;date:string;time:string;transferReference:string}):Promise<void>{
 const text=[
  "SLP PAYMENT RECEIPT SUBMITTED",
  "",
  "Customer: "+plain(payment.customerName),
  "Payment code: "+plain(payment.code),
  "Transfer reference: "+plain(payment.transferReference),
  "Appointment: "+plain(payment.date)+" at "+plain(payment.time),
  "",
  "Open the admin payment checker:",
  "https://slp-massage-therapy.chefinsol2.workers.dev/admin/payments"
 ].join("\n");
 try{await sendTelegramMessage(db,sessionSecret,text);}catch(error){console.error("SLP Telegram payment notification failed:",error instanceof Error?error.message:"Unknown error");}
}
