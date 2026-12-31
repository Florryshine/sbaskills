# SBA Premium Class operations

## What ships

- Public conversion page: `/premium` (the global ticker links here).
- Premium community: `/community/premium-class`.
- Monthly plan seeded at ₦2,000 for 30 days.
- Paystack checkout is initialized server-side from the active plan row; the browser cannot set the amount or student ID.
- Payment is verified directly with Paystack before the database grants access. The webhook and return-page verification share the same idempotent fulfillment function.
- Expiry removes only the student's `premium-class` community membership. It does not delete the SBA profile, payment history, or learning records.
- Admin plan editor: `/admin/premium`.

## Required production configuration

1. Confirm `PAYSTACK_SECRET_KEY` is present in the production environment.
2. In the Paystack dashboard, register this webhook endpoint:
   `https://shineybrainacademy.com.ng/api/webhooks/paystack-premium`
3. Set `CRON_SECRET` to a long random secret in the production environment.
4. Configure cron-job.org to call this endpoint every 15–30 minutes:
   `https://shineybrainacademy.com.ng/api/cron/premium-expiry`
   Add the HTTP header `Authorization: Bearer <the exact CRON_SECRET value>`.
5. Redeploy after adding or changing environment variables.

The expiry route intentionally rejects calls without the matching bearer secret. Do not put the secret in a browser URL or public repository.

## Video placeholder

The Premium page displays a designed placeholder until `NEXT_PUBLIC_SBA_PREMIUM_VSL_URL` is configured. Upload the final edited VSL to SBA's media storage, then set this public media URL in the production environment and redeploy.

## Plan management

Use `/admin/premium` to add or edit plans. Amount is entered in naira and stored in kobo; duration is in days. Deactivating a plan hides it from checkout but does not remove past payment records or current student entitlements.

The monthly plan is currently ₦2,000 for 30 days. Other plans should only be activated after their price and duration are approved.

## Important rollout checks

- Apply the new Supabase migration before deploying the application code.
- Confirm the `premium-class` community and its five channels appear in the community admin.
- Make a low-value controlled Paystack test with a test student account.
- Confirm a successful payment creates one payment record, one active subscription, and one active community membership.
- Confirm a duplicate webhook does not extend access twice.
- Confirm the scheduled expiry job removes membership while leaving the profile and payment history intact.
- Do not publish the checkout link until the production webhook and expiry cron are configured and tested.
