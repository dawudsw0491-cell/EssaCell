create table public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role_id text not null unique check (role_id = upper(trim(role_id)) and role_id ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
  display_name text not null check (length(trim(display_name)) between 1 and 100),
  access_role text not null default 'STAFF' check (access_role in ('SUPER_ADMIN','ADMIN','STAFF')),
  auth_email text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.user_profiles enable row level security;
revoke all on public.user_profiles from anon, authenticated;
