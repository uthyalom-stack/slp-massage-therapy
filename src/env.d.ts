/// <reference types="astro/client" />

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
}

interface R2MediaObject {
  body: ReadableStream;
  httpMetadata?: { contentType?: string; cacheControl?: string };
  httpEtag?: string;
}
interface R2MediaBucket {
  put(key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string; cacheControl?: string } }): Promise<unknown>;
  get(key: string): Promise<R2MediaObject | null>;
  list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<{ objects: Array<{ key: string; size: number; uploaded: Date; httpMetadata?: { contentType?: string } }>; truncated: boolean; cursor?: string }>;
  delete(key: string): Promise<void>;
}
interface Env {
  DB?: D1Database;
  MEDIA?: R2MediaBucket;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
  RESEND_API_KEY?: string;
}

declare module "cloudflare:workers" {
  export const env: Env;
}
