import type { APIRoute } from "astro";

// The old Administracja tile page is gone: every admin page is in the menu (the sidebar, or
// "Więcej" in the phone bar) and the Pulpit sums the facility up. Old links land on the Pulpit.
export const GET: APIRoute = (context) => {
  return context.redirect("/dashboard");
};
