/// <reference types="@cloudflare/workers-types" />

declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    AMAZON_ASSOCIATE_TAG?: string;
    IMPORT_SECRET?: string;
    TELEGRAM_BOT_TOKEN?: string;
    TELEGRAM_CHANNEL_ID?: string;
  }
}
