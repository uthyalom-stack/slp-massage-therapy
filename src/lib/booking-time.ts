export function localDateInTimezone(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return get("year") + "-" + get("month") + "-" + get("day");
}

export function localTimeAsUtc(date: string, time: string, timezone: string): number | null {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date) || !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(time)) return null;
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const candidate = Date.UTC(year, month - 1, day, hour, minute);
  const format = (value: Date) => new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(value);
  const first = format(new Date(candidate));
  const get = (parts: Intl.DateTimeFormatPart[], type: string) => Number(parts.find((part) => part.type === type)?.value);
  const represented = Date.UTC(get(first, "year"), get(first, "month") - 1, get(first, "day"), get(first, "hour"), get(first, "minute"));
  const utc = candidate - (represented - candidate);
  const verified = format(new Date(utc));
  const expected = [year, month, day, hour, minute].map((value, index) => String(value).padStart(index === 0 ? 4 : 2, "0"));
  const actual = ["year", "month", "day", "hour", "minute"].map((type) => verified.find((part) => part.type === type)?.value ?? "");
  return expected.every((value, index) => value === actual[index]) ? utc : null;
}

export function minutesOfDay(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}
