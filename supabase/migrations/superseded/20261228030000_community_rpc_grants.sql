-- Community SECURITY DEFINER functions are intentionally callable only by authenticated users.
-- Trigger functions are not RPC endpoints and must not be callable directly.
revoke all on function public.is_community_room_member(uuid) from public, anon;
revoke all on function public.community_room_role(uuid) from public, anon;
revoke all on function public.join_community_room(uuid) from public, anon;
revoke all on function public.edit_community_message(uuid, text, jsonb) from public, anon;
revoke all on function public.remove_community_message(uuid) from public, anon;
revoke all on function public.enforce_community_room_capacity() from public, anon, authenticated;

grant execute on function public.is_community_room_member(uuid) to authenticated;
grant execute on function public.community_room_role(uuid) to authenticated;
grant execute on function public.join_community_room(uuid) to authenticated;
grant execute on function public.edit_community_message(uuid, text, jsonb) to authenticated;
grant execute on function public.remove_community_message(uuid) to authenticated;
