-- Keep public views subject to the querying user's RLS policies.
alter view public.daily_challenge_scores set (security_invoker = true);
alter view public.leaderboard_profiles set (security_invoker = true);
