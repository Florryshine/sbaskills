-- The helper is called by SECURITY DEFINER dispatchers; it must not be callable by browser roles.
revoke all on function public.sba_dispatch_via_cloudflare(text,jsonb) from public, anon, authenticated;
grant execute on function public.sba_dispatch_via_cloudflare(text,jsonb) to service_role;
