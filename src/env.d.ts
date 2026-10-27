declare namespace App {
  interface Locals {
    user: import("@supabase/supabase-js").User | null;
    role: import("@/types").UserRole | null;
    /** The signed-in user's "Imię Nazwisko"; null until they give one ("Moje konto"). */
    name: string | null;
  }
}
