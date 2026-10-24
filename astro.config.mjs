// @ts-check
import { defineConfig, envField } from "astro/config";

import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import cloudflare from "@astrojs/cloudflare";

// https://astro.build/config
export default defineConfig({
  output: "server",
  integrations: [react(), sitemap()],
  vite: {
    plugins: [tailwindcss()],
  },
  // No Astro sessions or image transforms are used: this keeps the Worker free of
  // the adapter's default SESSION (KV) and IMAGES bindings.
  session: false,
  adapter: cloudflare({ imageService: "passthrough" }),
  env: {
    schema: {
      SUPABASE_URL: envField.string({ context: "server", access: "secret", optional: true }),
      SUPABASE_KEY: envField.string({ context: "server", access: "secret", optional: true }),
      // Bypasses RLS: read only by src/lib/supabase-admin.ts (lint enforces who imports it).
      SUPABASE_SERVICE_ROLE_KEY: envField.string({ context: "server", access: "secret", optional: true }),
      // Email: Resend in production; Mailpit from the local Supabase stack in development and CI.
      EMAIL_TRANSPORT: envField.enum({
        context: "server",
        access: "secret",
        values: ["resend", "mailpit"],
        default: "resend",
      }),
      EMAIL_FROM: envField.string({ context: "server", access: "secret", optional: true }),
      RESEND_API_KEY: envField.string({ context: "server", access: "secret", optional: true }),
      MAILPIT_URL: envField.string({ context: "server", access: "secret", optional: true }),
    },
  },
});
