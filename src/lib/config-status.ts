import { SUPABASE_URL, SUPABASE_KEY, SUPABASE_SERVICE_ROLE_KEY } from "astro:env/server";
import { emailConfigured } from "@/lib/email";

export interface ConfigStatus {
  name: string;
  configured: boolean;
  message: string;
  docsUrl?: string;
  docsLabel?: string;
}

export const configStatuses: ConfigStatus[] = [
  {
    name: "Supabase",
    configured: Boolean(SUPABASE_URL && SUPABASE_KEY),
    message: "Supabase nie jest skonfigurowany — funkcje uwierzytelniania są wyłączone.",
    docsUrl: "https://github.com/przeprogramowani/10x-astro-starter#supabase-configuration",
    docsLabel: "Zobacz instrukcję konfiguracji",
  },
  {
    name: "E-mail",
    configured: Boolean(SUPABASE_SERVICE_ROLE_KEY) && emailConfigured(),
    message: "Wysyłka e-maili nie jest skonfigurowana — nie można tworzyć kont pracowników.",
  },
];

export const missingConfigs = configStatuses.filter((s) => !s.configured);
