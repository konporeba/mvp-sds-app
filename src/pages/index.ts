import type { APIRoute } from "astro";
import { landingPath } from "@/lib/landing";

export const GET: APIRoute = (context) => {
  return context.redirect(context.locals.user ? landingPath(context.locals.role) : "/auth/signin");
};
