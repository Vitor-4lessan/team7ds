declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    PEPPER: string;
    SHEETS_WEBAPP_URL?: string;
    SHEETS_HMAC_SECRET?: string;
    BOT_API_KEY?: string;
    TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
