# Telegram lead tracking preview — existing invite link
The existing Telegram invite URL is unchanged. It opens directly when clicked without waiting for any tracking service. There is no new invite creation, automatic redirect, or bot interaction required from the visitor.

This branch does not modify production. The preview intentionally disables the existing Meta Pixel because it used to send Lead on click. Before a production release, configure and test the Pixel and an approved campaign optimization strategy; do not merge while active campaigns rely on the old Lead behavior.

A separate tracking bot may be added as a channel admin with can_invite_users and a webhook (/api/telegram-webhook with secret_token and allowed_updates including chat_join_request). Do not reset the existing bot's webhook or revoke its links. The webhook counts channel-wide join requests, not just ads or this landing page, and does not require the original invite link to be visible to the bot. Telegram must deliver join request events; direct approved membership is not counted.

Configure these securely in preview only:
- TELEGRAM_TRACKING_ENABLED=true
- TELEGRAM_CHAT_ID (numeric chat id)
- TELEGRAM_WEBHOOK_SECRET (random secret, also used when registering webhook)
- UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (dedicated storage)
- TRACKING_REPORT_SECRET (separate random secret)

Click tracking is best effort and will never block direct access. Clicks and channel-wide join requests are independent numbers. Join requests are deduplicated via a keyed digest of user ID for 30 days; raw Telegram user profiles are not stored. Daily counts expire after 90 days. GET /api/telegram-stats?date=YYYY-MM-DD requires Authorization: Bearer <report secret>. Do not calculate an attributed ad conversion rate from these counts or send channel-wide joins to Meta as ad conversions. Actual live bot and database must be tested before production.
