-- ============================================================================
-- Security hardening — 2026-12-30
--
-- Fixes, without dropping or altering any data:
--   1. Privilege escalation: sign-up metadata could set role='admin', and any
--      student could UPDATE their own profiles.role to 'admin'.
--   2. Points: add_points / redeem_points / update_streak accepted any
--      p_user_id and any amount from any logged-in user (mint / spend others).
--   3. RLS gaps: podcast_batch_jobs had no RLS; theory_questions "admin"
--      policy only checked "logged in"; students could self-enrol in paid
--      courses; anyone could insert their own certificate.
--   4. Missing pieces the app already calls: increment_coupon_usage RPC,
--      landing_orders table (playbook sales were recorded nowhere).
--
-- Every statement is idempotent. Safe to re-run. Nothing here deletes rows.
-- Review, then run in the Supabase SQL editor (or `supabase db push`).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. PROFILES: role can only come from an admin / service role.
-- ---------------------------------------------------------------------------

-- 1a. New sign-ups are always students. (Admin-created accounts set the role
--     explicitly via the service-role client in /api/school/staff and
--     /api/school/bulk-import, so nothing depends on metadata role any more.)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, phone, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    new.email,
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    'student'
  )
  on conflict (id) do update set
    full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name),
    email = excluded.email,
    phone = coalesce(nullif(excluded.phone, ''), public.profiles.phone);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 1b. Privileged profile columns are protected at the column level, no matter
--     what a policy allows. The service role (auth.uid() is null) and real
--     admins pass through; everyone else can only change their own
--     non-privileged fields and can never grant themselves a role.
create or replace function public.protect_profile_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_is_admin boolean := false;
begin
  if v_caller is null then
    return new; -- service role / dashboard
  end if;

  select exists (
    select 1 from public.profiles where id = v_caller and role = 'admin'
  ) into v_is_admin;

  if v_is_admin then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.id is distinct from v_caller then
      raise exception 'You can only create your own profile.';
    end if;
    if new.role is distinct from 'student' then
      raise exception 'New accounts always start as students.';
    end if;
    return new;
  end if;

  -- UPDATE by a non-admin: these columns are frozen.
  if (new.role is distinct from old.role)
     or (new.school_id is distinct from old.school_id)
     or (new.is_active is distinct from old.is_active)
     or (new.referred_by is distinct from old.referred_by)
     or (new.referral_rewarded is distinct from old.referral_rewarded)
     or (new.email is distinct from old.email) then
    raise exception 'You cannot change account role, school, status or referral fields yourself.';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_protect_privileged on public.profiles;
create trigger profiles_protect_privileged
  before insert or update on public.profiles
  for each row execute procedure public.protect_profile_privileged_fields();

-- ---------------------------------------------------------------------------
-- 2. POINTS: server-owned amounts, caller checks, de-duplication.
-- ---------------------------------------------------------------------------

create table if not exists public.point_rules (
  action_type text primary key,
  points integer not null check (points >= 0),
  once_per_reference boolean not null default true,
  daily_limit integer check (daily_limit is null or daily_limit >= 1)
);
alter table public.point_rules enable row level security;

insert into public.point_rules (action_type, points, once_per_reference, daily_limit) values
  ('jamb_practice', 10, false, 20),   -- per practice session, capped per day
  ('quiz_complete', 10, true, null),  -- quizzes.points_reward overrides when set
  ('boss_defeated', 100, true, null), -- boss_battles.reward_xp overrides when set
  ('achievement', 0, true, null),     -- achievements.reward_xp overrides when set
  ('referral', 50, true, null),       -- awarded to the referrer (another user)
  ('signup_bonus', 30, true, null),   -- awarded to the new account
  ('login', 5, true, 1)
on conflict (action_type) do update set
  once_per_reference = excluded.once_per_reference,
  daily_limit = excluded.daily_limit;

create or replace function add_points(
  p_user_id uuid,
  p_points integer,
  p_reason text,
  p_action_type text,
  p_reference_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_caller_role text;
  v_rule public.point_rules%rowtype;
  v_points integer;
begin
  if v_caller is not null then
    select role into v_caller_role from public.profiles where id = v_caller;
  end if;
  v_caller_role := coalesce(v_caller_role, '');

  -- Who may award to whom: the owner, an admin, a tutor (bonus only),
  -- the service role, or the two referral actions (paid to another user).
  if v_caller is not null and v_caller <> p_user_id
     and v_caller_role not in ('admin', 'tutor')
     and p_action_type not in ('referral', 'signup_bonus') then
    raise exception 'You can only manage your own points.';
  end if;
  if p_action_type = 'tutor_bonus' and v_caller is not null and v_caller_role not in ('admin', 'tutor') then
    raise exception 'Only a tutor or an admin can award a bonus.';
  end if;

  if v_caller is null or v_caller_role in ('admin', 'tutor') then
    -- Trusted caller (service role, admin, tutor bonus): amount as given.
    v_points := greatest(coalesce(p_points, 0), 0);
  else
    -- Student caller: the amount comes from the server, never from the client.
    select * into v_rule from public.point_rules where action_type = p_action_type;
    if not found then
      raise exception 'Unknown point action: %', p_action_type;
    end if;
    v_points := v_rule.points;
    if p_reference_id is not null then
      if p_action_type = 'quiz_complete' then
        begin
          select greatest(coalesce(points_reward, v_rule.points), 0) into v_points from public.quizzes where id = p_reference_id;
        exception when others then v_points := v_rule.points;
        end;
      elsif p_action_type = 'boss_defeated' then
        begin
          select greatest(coalesce(reward_xp, v_rule.points), 0) into v_points from public.boss_battles where id = p_reference_id;
        exception when others then v_points := v_rule.points;
        end;
      elsif p_action_type = 'achievement' then
        begin
          select greatest(coalesce(reward_xp, v_rule.points), 0) into v_points from public.achievements where id = p_reference_id;
        exception when others then v_points := v_rule.points;
        end;
      end if;
    end if;

    if v_rule.once_per_reference and p_reference_id is not null
       and exists (
         select 1 from public.points_log
         where user_id = p_user_id and action_type = p_action_type and reference_id = p_reference_id
       ) then
      return; -- already awarded for this exact item
    end if;

    if v_rule.daily_limit is not null
       and (select count(*) from public.points_log
            where user_id = p_user_id and action_type = p_action_type
              and created_at >= date_trunc('day', now())) >= v_rule.daily_limit then
      return; -- daily cap reached
    end if;
  end if;

  if v_points is null or v_points = 0 then
    return;
  end if;

  insert into public.user_points (user_id, total_points)
  values (p_user_id, v_points)
  on conflict (user_id) do update
    set total_points = public.user_points.total_points + v_points,
        updated_at = now();

  insert into public.points_log (user_id, points, reason, action_type, reference_id)
  values (p_user_id, v_points, p_reason, p_action_type, p_reference_id);
end;
$$;

create or replace function update_streak(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_last_date date;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then
    raise exception 'You can only update your own streak.';
  end if;

  select last_activity_date into v_last_date from public.user_points where user_id = p_user_id;

  insert into public.user_points (user_id, streak_days, last_activity_date)
  values (p_user_id, 1, current_date)
  on conflict (user_id) do update
    set streak_days = case
          when public.user_points.last_activity_date = current_date then public.user_points.streak_days
          when public.user_points.last_activity_date = current_date - 1 then public.user_points.streak_days + 1
          else 1
        end,
        last_activity_date = current_date,
        updated_at = now();

  -- profiles.streak_days is what the UI reads (lib/gamification.js); keep both in step.
  update public.profiles set streak_days = public.user_points.streak_days where id = p_user_id;
end;
$$;

create or replace function redeem_points(p_user_id uuid, p_reward_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cost integer;
  v_available integer;
  v_active boolean;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then
    raise exception 'You can only redeem your own points.';
  end if;

  select cost_points, is_active into v_cost, v_active from public.rewards where id = p_reward_id;

  if v_cost is null then
    return jsonb_build_object('success', false, 'message', 'Reward not found');
  end if;
  if not v_active then
    return jsonb_build_object('success', false, 'message', 'Reward is no longer available');
  end if;

  select (total_points - redeemed_points) into v_available from public.user_points where user_id = p_user_id;
  v_available := coalesce(v_available, 0);

  if v_available < v_cost then
    return jsonb_build_object('success', false, 'message', 'Not enough points', 'available', v_available, 'cost', v_cost);
  end if;

  update public.user_points set redeemed_points = redeemed_points + v_cost, updated_at = now() where user_id = p_user_id;

  insert into public.redemptions (user_id, reward_id, cost_points) values (p_user_id, p_reward_id, v_cost);

  insert into public.points_log (user_id, points, reason, action_type, reference_id)
  values (p_user_id, -v_cost, 'Redeemed reward', 'redemption', p_reward_id);

  return jsonb_build_object('success', true, 'remaining', v_available - v_cost);
end;
$$;

revoke execute on function add_points(uuid, integer, text, text, uuid) from public, anon;
revoke execute on function update_streak(uuid) from public, anon;
revoke execute on function redeem_points(uuid, uuid) from public, anon;
grant execute on function add_points(uuid, integer, text, text, uuid) to authenticated, service_role;
grant execute on function update_streak(uuid) to authenticated, service_role;
grant execute on function redeem_points(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. RLS gaps.
-- ---------------------------------------------------------------------------

-- 3a. podcast_batch_jobs had RLS disabled: readable/writable with the public
--     anon key. Only the podcast routes (service role) use it.
alter table public.podcast_batch_jobs enable row level security;

-- 3b. theory_questions: the policy named "admins" only checked "logged in",
--     so any student could edit or delete the published theory bank.
drop policy if exists "Authenticated admins can manage theory questions" on public.theory_questions;
create policy "Authenticated admins can manage theory questions"
  on public.theory_questions
  for all
  using (public.is_admin())
  with check (public.is_admin());

-- 3c. Students may only self-enrol in FREE courses (server-side price = 0).
--     Paid enrolments are written by /api/verify-payment with the service
--     role after Paystack confirms the transaction.
drop policy if exists "enrollments_student_insert" on public.enrollments;
create policy "enrollments_student_insert"
  on public.enrollments
  for insert
  with check (
    public.is_admin()
    or (
      student_id = auth.uid()
      and coalesce(payment_type, 'free') = 'free'
      and coalesce(amount_paid, 0) = 0
      and exists (select 1 from public.courses c where c.id = course_id and coalesce(c.price, 0) = 0)
    )
  );

-- 3d. A student may insert a certificate only for a course whose lessons they
--     have ALL completed (the same rule /api/courses/[id]/completion applies).
--     Before this, any student could mint a certificate directly.
drop policy if exists "certificates_owner_insert" on public.certificates;
create policy "certificates_owner_insert"
  on public.certificates
  for insert
  with check (
    public.is_admin()
    or (
      student_id = auth.uid()
      and exists (select 1 from public.lessons l where l.course_id = certificates.course_id)
      and not exists (
        select 1 from public.lessons l
        where l.course_id = certificates.course_id
          and not exists (
            select 1 from public.lesson_progress lp
            where lp.student_id = auth.uid()
              and lp.lesson_id = l.id
              and coalesce(lp.completed, false) = true
          )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 4. Missing pieces the application already depends on.
-- ---------------------------------------------------------------------------

-- 4a. lib/landingCoupons.js applyCouponUsage() calls this RPC; it did not exist,
--     so coupon max_uses was never enforced.
create or replace function public.increment_coupon_usage(p_code text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_used integer;
begin
  update public.landing_coupons
     set used_count = coalesce(used_count, 0) + 1
   where upper(code) = upper(trim(p_code))
     and (max_uses is null or coalesce(used_count, 0) < max_uses)
  returning used_count into v_used;
  return v_used;
end;
$$;
revoke execute on function public.increment_coupon_usage(text) from public, anon;
grant execute on function public.increment_coupon_usage(text) to service_role;

-- 4b. Playbook sales were recorded nowhere except Paystack. /api/landing/verify
--     now inserts a row here for every confirmed payment, and /api/admin/landing/orders
--     lists them.
create table if not exists public.landing_orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  product_slug text not null,
  product_name text,
  amount_naira integer not null check (amount_naira >= 0),
  base_price_naira integer,
  coupon_code text,
  email text not null,
  customer_name text,
  status text not null default 'paid',
  paid_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists landing_orders_paid_at_idx on public.landing_orders (paid_at desc);
create index if not exists landing_orders_email_idx on public.landing_orders (lower(email));
alter table public.landing_orders enable row level security;
-- No policies: only the service role (verify route + admin API) can touch it.
