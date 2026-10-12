/// <reference types="astro/client" />
/// <reference types="@astrojs/cloudflare" />

type Runtime = import('@astrojs/cloudflare').Runtime<Env>;

interface Env {
  TMS_DB: D1Database;
}

declare namespace App {
  interface Locals extends Runtime {
    user?: {
      id: string;
      username: string;
    };
  }
}
