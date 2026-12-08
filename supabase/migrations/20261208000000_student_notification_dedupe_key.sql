-- Make content and follow-up notification deduplication atomic across overlapping workers.
-- Existing rows were checked for duplicate (user, type, dedupe_key) combinations before adding this index.
create unique index if not exists student_notifications_dedupe_key_uidx
  on public.student_notifications (user_id, type, (metadata ->> 'dedupe_key'))
  where metadata ? 'dedupe_key';
