-- Havan Prabha database setup (version 2).
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run.
-- It is safe to run more than once, and safe to run on top of the earlier version:
-- it only adds what is missing and never deletes orders.

-- 1. Products and prices. Change them in Table Editor > products.
create table if not exists public.products (
  id text primary key,
  name text not null,
  price_rupees integer not null check (price_rupees > 0),
  pack text,
  price_is_sample boolean not null default true,
  active boolean not null default true,
  sort integer not null default 0
);

insert into public.products (id, name, price_rupees, sort) values
  ('ganesh','Shri Ganesh Tatva',199,1),
  ('krishna','Shri Krishna Tatva',199,2),
  ('shani','Shri Shani Tatva',199,3),
  ('shiv','Shri Shiv Tatva',199,4),
  ('navagraha','Shri Navagraha Tatva',199,5),
  ('lakshmi','Shri Lakshmi Tatva',199,6),
  ('mangal','Shri Mangal Tatva',199,7),
  ('hanuman','Shri Hanuman Tatva',199,8),
  ('vastu','Shri Vastu Dosha Nivaran Tatva',199,9),
  ('kuber','Shri Kuber Tatva',199,10),
  ('sai','Shri Sai Baba Tatva',199,11),
  ('surya','Shri Surya Devta Tatva',199,12)
on conflict (id) do nothing;

-- 2. Shop settings. Change them in Table Editor > settings (edit the "value" box).
--    delivery_charge      Delivery charge in rupees, for example 60. Use 0 for free delivery.
--                         Leave empty while it is undecided: the site then says "To be confirmed".
--    free_delivery_above  Orders of this many rupees or more get free delivery. Leave empty for none.
create table if not exists public.settings (
  key text primary key,
  value text not null default '',
  note text
);
insert into public.settings (key, value, note) values
  ('delivery_charge', '', 'Delivery charge in rupees. 0 = free. Empty = to be confirmed.'),
  ('free_delivery_above', '', 'Order value in rupees from which delivery is free. Empty = never.')
on conflict (key) do nothing;

-- 3. People who can see and manage all orders on the site (the "Manage orders" page).
--    Add more people in Table Editor > admins, one sign-in email per row.
create table if not exists public.admins (
  email text primary key
);
insert into public.admins (email) values ('havanprabha@gmail.com') on conflict do nothing;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.admins
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- 4. Orders. Created only by the website's server, never directly by a browser.
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id uuid references auth.users (id) on delete set null,
  email text,
  name text not null,
  phone text not null,
  address text not null,
  city text not null,
  state text not null,
  pincode text not null,
  items jsonb not null,
  subtotal integer not null,
  delivery_charge integer,
  total integer not null,
  status text not null default 'awaiting_payment' check (status in
    ('awaiting_payment','paid','packed','shipped','delivered','cancelled','payment_failed','test_unpaid')),
  payment_mode text not null default 'none',
  razorpay_order_id text unique,
  razorpay_payment_id text,
  paid_at timestamptz,
  tracking text,
  admin_note text
);
create index if not exists orders_user_idx on public.orders (user_id, created_at desc);
create index if not exists orders_created_idx on public.orders (created_at desc);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();

-- 5. Contact form messages and newsletter sign ups.
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 200),
  email text not null check (char_length(email) between 3 and 320),
  topic text check (char_length(topic) <= 100),
  message text not null check (char_length(message) between 1 and 5000)
);
create table if not exists public.subscribers (
  email text primary key check (char_length(email) between 3 and 320),
  created_at timestamptz not null default now()
);

-- 6. Who can see what (row level security).
alter table public.products enable row level security;
alter table public.settings enable row level security;
alter table public.admins enable row level security;
alter table public.orders enable row level security;
alter table public.messages enable row level security;
alter table public.subscribers enable row level security;

drop policy if exists "Anyone can read products" on public.products;
create policy "Anyone can read products" on public.products for select using (true);

drop policy if exists "Anyone can read settings" on public.settings;
create policy "Anyone can read settings" on public.settings for select using (true);

drop policy if exists "Customers see their own orders, admins see all" on public.orders;
create policy "Customers see their own orders, admins see all" on public.orders
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists "Admins update orders" on public.orders;
create policy "Admins update orders" on public.orders
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Anyone can send a message" on public.messages;
create policy "Anyone can send a message" on public.messages for insert to anon, authenticated with check (true);
drop policy if exists "Admins read messages" on public.messages;
create policy "Admins read messages" on public.messages for select to authenticated using (public.is_admin());

drop policy if exists "Anyone can subscribe" on public.subscribers;
create policy "Anyone can subscribe" on public.subscribers for insert to anon, authenticated with check (true);
drop policy if exists "Admins read subscribers" on public.subscribers;
create policy "Admins read subscribers" on public.subscribers for select to authenticated using (public.is_admin());

-- 7. Exact permissions. Browsers may only read the catalogue, read their own orders,
--    and send messages. Admins may change an order's status, tracking and note, never amounts.
revoke all on public.products, public.settings, public.admins, public.orders,
  public.messages, public.subscribers from anon, authenticated;
grant usage on schema public to anon, authenticated, service_role;
grant select on public.products, public.settings to anon, authenticated;
grant select on public.orders to authenticated;
grant update (status, tracking, admin_note) on public.orders to authenticated;
grant insert on public.messages, public.subscribers to anon, authenticated;
grant select on public.messages, public.subscribers to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- The website's server (secret key) needs full access to these tables.
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Tell the API about the new tables straight away.
notify pgrst, 'reload schema';

select 'Havan Prabha database is ready.' as result;
