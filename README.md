# Little Chick Nest – website admin

Separate admin panel for the new website (repo `main`). Log in with an admin account (profiles.role = 'admin', same accounts as the shop).
Manage hens, notice-board posts, cameras, every link/picture/text on the pages, members, messages, and connect Stripe.
Static app (esbuild). `node tools/build.mjs` → `dist/`. Uses the Supabase project's publishable key only; all permissions are enforced by row-level security.
