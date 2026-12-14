# The 60's Palace POS — Black & Gold Edition

This is the first connected-app project scaffold for the restaurant POS. It includes a responsive browser POS, Supabase database schema, role-aware branch access policies, the North Legon branch seed, and the menu CSV.

## Included in this package
- Phone/tablet/desktop-friendly POS screen
- Staff email/password sign-in
- Product catalogue with search and category filters
- Dine-in, takeaway and delivery order types
- Cash, Mobile Money, card and credit payment recording
- Order and order-item storage in Supabase
- Recent sales list
- Branch-aware data access with owner, manager, cashier, waiter and kitchen roles
- Branch-specific price override table in the database

## Important status
This is an implementation starter, **not a deployed or live POS**. No cloud project, domain, hosting account, printer, payment gateway or staff accounts have been connected. The browser app only becomes shared across devices after you configure and deploy it against your own Supabase project and hosting provider.

## Setup
1. Create a Supabase project at https://supabase.com.
2. In Supabase, open SQL Editor and run `supabase/schema.sql`.
3. Create the owner's user in Authentication → Users.
4. Copy that user's UUID. In SQL Editor, add an owner profile:
   ```sql
   insert into public.profiles(id, full_name, role, branch_id)
   values ('PASTE_AUTH_USER_UUID', 'Restaurant Owner', 'owner', null);
   ```
5. In Supabase Table Editor, open `products` and import `60s_Palace_POS_Menu_Import.csv`. Map:
   - `branch_id` → leave blank for shared/master products (recommended for this first import)
   - `branch_name` → do not import (not a database column)
   - `category` → category
   - `product_name` → product_name
   - `default_price_GHS` → default_price
   - `active` → active
   - `track_stock` → track_stock
   - `notes` → notes
   The CSV's `branch_id` text value is a branch code, not a UUID. Leave it out during import. Shared master products have a null branch_id and are visible to all branches.
6. Copy `.env.example` to `.env` and enter your Supabase Project URL and public anon/publishable key. Never use the service-role key in this browser app.
7. Install Node.js, then run:
   ```bash
   npm install
   npm run dev
   ```
8. Deploy the built site to a static hosting service (for example Vercel or Netlify), adding the same two environment variables in its project settings.

## Adding staff
Create each staff login under Supabase Authentication → Users. Then insert a matching profile row. Example:
```sql
insert into public.profiles(id, full_name, role, branch_id)
values ('STAFF_AUTH_USER_UUID', 'Cashier One', 'cashier',
        (select id from public.branches where code='PAL-001'));
```
Allowed role values: `owner`, `manager`, `cashier`, `waiter`, `kitchen`.

## Security and production checklist
- Keep the service-role key private; it must never be put in `.env` for this frontend.
- The SQL applies row-level security so branch users are limited to their branch and owner users can see consolidated data.
- Have the database policies reviewed before real trading.
- Add server-side checkout validation before production so prices and totals are calculated and verified by the database, not trusted from the browser.
- Configure backups, audit logging, receipt printer support, kitchen display/tickets, inventory recipes and stock movements, expense reporting, refunds/void approval and daily closeout before treating this as a complete restaurant system.

## Menu catalogue
`60s_Palace_POS_Menu_Import.csv` is the source import. Product stock tracking remains disabled until ingredient recipes and stock units are defined.
