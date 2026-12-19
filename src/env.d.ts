/// <reference types="astro/client" />
/// <reference types="@astrojs/cloudflare" />

type Runtime = import('@astrojs/cloudflare').Runtime<Env>;

interface Env {
  TMS_DB: D1Database;
  TMS_API_KEY?: string;
}

declare namespace App {
  interface Locals extends Runtime {
    user?: {
      id: string;
      username: string;
      displayName: string | null;
      role: 'ADMIN' | 'TEACHER';
      isActive: boolean;
      mustChangePassword: boolean;
    };
  }
}
