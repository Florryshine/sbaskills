-- SBA Premium Class: server-verified payments and time-bound community access.
-- Payment history and student accounts are retained after access expires.

create table if not exists public.premium_plans (
  slug text primary key check (slug ~ '^[a-z0-9-]{2,40}$'),
  name text not null check (char_length(name) between 2 and 80),
  amount_kobo integer not null check (amount_kobo > 0),
  duration_days integer not null check (duration_days between 1 and 366),
  active boolean not null default true,
  position integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.premium_payment_intents (
  paystack_reference text primary key,
  user_id uuid not null references public.profiles(id) on delete restrict,
  plan_slug text not null references public.premium_plans(slug) on delete restrict,
  amount_kobo integer not null check (amount_kobo > 0),
  duration_days integer not null check (duration_days between 1 and 366),
  status text not null default 'pending' check (status in ('pending', 'success', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists premium_payment_intents_user_idx on public.premium_payment_intents(user_id, created_at desc);

create table if not exists public.premium_payments (
  id uuid primary key default gen_random_uuid(),
  paystack_reference text not null unique,
  user_id uuid not null references public.profiles(id) on delete restrict,
  plan_slug text not null references public.premium_plans(slug) on delete restrict,
  amount_kobo integer not null check (amount_kobo > 0),
  status text not null default 'success' check (status in ('success', 'refunded')),
  paid_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists premium_payments_user_created_idx on public.premium_payments(user_id, created_at desc);

create table if not exists public.premium_subscriptions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  status text not null default 'active' check (status in ('active', 'expired', 'cancelled')),
  updated_at timestamptz not null default now()
);
create index if not exists premium_subscriptions_expiry_idx on public.premium_subscriptions(expires_at) where status = 'active';

alter table public.premium_plans enable row level security;
alter table public.premium_payment_intents enable row level security;
alter table public.premium_payments enable row level security;
alter table public.premium_subscriptions enable row level security;

drop policy if exists premium_plans_public_read on public.premium_plans;
create policy premium_plans_public_read on public.premium_plans
  for select to anon, authenticated using (active = true);
drop policy if exists premium_payments_own_read on public.premium_payments;
create policy premium_payments_own_read on public.premium_payments
  for select to authenticated using (user_id = auth.uid());
drop policy if exists premium_subscriptions_own_read on public.premium_subscriptions;
create policy premium_subscriptions_own_read on public.premium_subscriptions
  for select to authenticated using (user_id = auth.uid());

revoke insert, update, delete on public.premium_plans from anon, authenticated;
revoke all on public.premium_payment_intents from anon, authenticated;
revoke all on public.premium_payments from anon, authenticated;
revoke all on public.premium_subscriptions from anon, authenticated;
grant select on public.premium_plans to anon, authenticated;
grant select on public.premium_payments, public.premium_subscriptions to authenticated;
grant all on public.premium_plans, public.premium_payment_intents, public.premium_payments, public.premium_subscriptions to service_role;

insert into public.premium_plans (slug, name, amount_kobo, duration_days, active, position)
values ('monthly', 'Monthly Premium Class', 200000, 30, true, 1)
on conflict (slug) do update set
  name = excluded.name,
  amount_kobo = excluded.amount_kobo,
  duration_days = excluded.duration_days,
  active = excluded.active,
  position = excluded.position,
  updated_at = now();

insert into public.communities (slug, name, description, emoji, kind, join_policy, auto_join_new_students)
values ('premium-class', 'SBA Premium Class', 'Exclusive learning community for active SBA Premium students.', '⭐', 'cohort', 'approval', false)
on conflict (slug) do nothing;

insert into public.community_channels (community_id, slug, name, description, kind, position)
select c.id, v.slug, v.name, v.description, v.kind, v.position
from public.communities c
cross join (values
  ('announcements', 'Premium Announcements', 'Official updates for Premium students.', 'announcements', 0),
  ('general', 'Premium Lounge', 'Connect with fellow Premium students.', 'text', 1),
  ('questions', 'Ask a Tutor', 'Ask academic questions and get help.', 'text', 2),
  ('materials', 'Class Materials', 'Premium notes and learning resources.', 'text', 3),
  ('live', 'Live Lessons', 'Chat during Premium live lessons.', 'live', 4)
) as v(slug, name, description, kind, position)
where c.slug = 'premium-class'
on conflict (community_id, slug) do nothing;

create or replace function public.premium_fulfil_payment(
  p_reference text,
  p_user_id uuid,
  p_plan_slug text,
  p_amount_kobo integer,
  p_paid_at timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_intent public.premium_payment_intents;
  v_existing public.premium_payments;
  v_expiry timestamptz;
  v_community_id uuid;
begin
  if p_reference is null or p_reference !~ '^SBAPREMIUM-[A-Za-z0-9_-]{8,100}$' then
    raise exception 'Invalid premium payment reference' using errcode = '22023';
  end if;
  select * into v_intent from public.premium_payment_intents where paystack_reference = p_reference for update;
  if not found then raise exception 'Premium payment intent not found' using errcode = 'P0002'; end if;
  if v_intent.user_id <> p_user_id or v_intent.plan_slug <> p_plan_slug or v_intent.amount_kobo <> p_amount_kobo then
    raise exception 'Payment details do not match the original checkout' using errcode = '23505';
  end if;
  if v_intent.status = 'failed' then raise exception 'This checkout attempt is no longer valid' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Student account not found' using errcode = '23503';
  end if;

  select * into v_existing from public.premium_payments where paystack_reference = p_reference for update;
  if found then
    if v_existing.user_id <> p_user_id or v_existing.plan_slug <> p_plan_slug or v_existing.amount_kobo <> p_amount_kobo then
      raise exception 'Payment reference does not match the original transaction' using errcode = '23505';
    end if;
    select expires_at into v_expiry from public.premium_subscriptions where user_id = p_user_id;
    return jsonb_build_object('status', 'active', 'expires_at', v_expiry, 'idempotent', true);
  end if;

  insert into public.premium_payments (paystack_reference, user_id, plan_slug, amount_kobo, paid_at)
  values (p_reference, p_user_id, p_plan_slug, p_amount_kobo, coalesce(p_paid_at, now()));
  update public.premium_payment_intents set status = 'success', updated_at = now() where paystack_reference = p_reference;

  insert into public.premium_subscriptions (user_id, starts_at, expires_at, status, updated_at)
  values (p_user_id, greatest(now(), coalesce(p_paid_at, now())),
          greatest(now(), coalesce(p_paid_at, now())) + make_interval(days => v_intent.duration_days),
          'active', now())
  on conflict (user_id) do update set
    starts_at = case when public.premium_subscriptions.expires_at > now() then public.premium_subscriptions.starts_at else greatest(now(), coalesce(p_paid_at, now())) end,
    expires_at = greatest(public.premium_subscriptions.expires_at, now(), coalesce(p_paid_at, now())) + make_interval(days => v_intent.duration_days),
    status = 'active',
    updated_at = now()
  returning expires_at into v_expiry;

  select id into v_community_id from public.communities where slug = 'premium-class' and not is_archived;
  if v_community_id is null then raise exception 'Premium community has not been provisioned' using errcode = 'P0002'; end if;
  insert into public.community_members (community_id, user_id, role, status)
  values (v_community_id, p_user_id, 'member', 'active')
  on conflict (community_id, user_id) do update set status = 'active', role = 'member', joined_at = now();

  return jsonb_build_object('status', 'active', 'expires_at', v_expiry, 'idempotent', false);
end $$;

create or replace function public.premium_expire_memberships(p_now timestamptz default now())
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_community_id uuid;
  v_count integer;
begin
  select id into v_community_id from public.communities where slug = 'premium-class';
  if v_community_id is null then return 0; end if;
  update public.premium_subscriptions set status = 'expired', updated_at = p_now
   where status = 'active' and expires_at <= p_now;
  with removed as (
    delete from public.community_members m
    using public.premium_subscriptions s
    where m.community_id = v_community_id and m.user_id = s.user_id
      and s.status = 'expired' and s.expires_at <= p_now
    returning m.user_id
  ) select count(*)::integer into v_count from removed;
  return coalesce(v_count, 0);
end $$;

revoke execute on function public.premium_fulfil_payment(text, uuid, text, integer, timestamptz) from public, anon, authenticated;
revoke execute on function public.premium_expire_memberships(timestamptz) from public, anon, authenticated;
grant execute on function public.premium_fulfil_payment(text, uuid, text, integer, timestamptz) to service_role;
grant execute on function public.premium_expire_memberships(timestamptz) to service_role;


-- Enforce the subscription timestamp in the community authorization helper as
-- well as cleaning up the membership row in the scheduled expiry job. This
-- closes the short window between expiry and the next cron execution.
create or replace function public.community_role(p_community_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when public.community_is_admin() then 'admin'
    when public.community_is_staff() then 'staff'
    when public.community_is_banned(p_community_id) then 'banned'
    when exists (
      select 1 from public.communities c
      where c.id = p_community_id and c.slug = 'premium-class'
    ) and not exists (
      select 1 from public.premium_subscriptions s
      where s.user_id = auth.uid() and s.status = 'active' and s.expires_at > now()
    ) then 'none'
    else coalesce((
      select case when m.status = 'active' then m.role else m.status end
      from public.community_members m
      where m.community_id = p_community_id and m.user_id = auth.uid()
    ), 'none')
  end;
$$;

create or replace function public.premium_admin_analytics()
returns table (
  total_payments bigint,
  gross_revenue_kobo bigint,
  active_students bigint,
  expired_students bigint
)
language sql stable security definer set search_path = public as $$
  select
    (select count(*) from public.premium_payments where status = 'success'),
    (select coalesce(sum(amount_kobo), 0)::bigint from public.premium_payments where status = 'success'),
    (select count(*) from public.premium_subscriptions where status = 'active' and expires_at > now()),
    (select count(*) from public.premium_subscriptions where status = 'expired' or expires_at <= now());
$$;

revoke execute on function public.premium_admin_analytics() from public, anon, authenticated;
grant execute on function public.premium_admin_analytics() to service_role;
