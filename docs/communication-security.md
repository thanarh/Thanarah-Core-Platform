# Voice and WhatsApp operational requirements

## Voice

Use HTTPS and configure only the gateway in use. Both endpoints reject unsigned requests. No callback host is derived from forwarded headers.

- Twilio: configure `TWILIO_AUTH_TOKEN` and `TWILIO_VOICE_WEBHOOK_URL` (the exact external HTTPS URL ending in `/api/v1/public/voice/twilio/incoming`, no query). Use POST, form encoding and Twilio's `X-Twilio-Signature`.
- Generic adapter: configure a separate random `VOICE_WEBHOOK_SECRET` of at least 32 characters. POST JSON to `/api/v1/public/voice/webhook/incoming` with `to`, `from`, `callSid` (3–64 identifier characters), and optionally `utterance` or `speechResult` (500 characters maximum). Send `X-Voice-Timestamp` as Unix seconds and `X-Voice-Signature` as lowercase hex HMAC-SHA384 of the timestamp, a period, and the exact request body bytes. Clock tolerance: five minutes. Both routes require E.164 numbers and bodies up to 8192 bytes.

Only the platform operator, after checking provider assignment and the clinic identity, may insert into the platform MongoDB collection `platform_verified_voice_numbers`. Store `_id` as the exact E.164 string including +, `tenantId` as the clinic UUID. The built-in unique `_id` index prevents a second assignment. Never copy self-reported settings into this collection. Revoke the assignment before releasing a number. The clinic then saves the same number and enables voice. Unprovisioned and legacy formatted settings do not route. Configure a communication retention period to record calls; without one no transcript is saved. TTL applies to new records; historical records without expiry require a separate authorized retention review.

Voice allows 500 webhook events and 200 simulator AI calls per tenant per UTC day. Live calls stay local and do not identify patients by caller ID. Repeated speech on the same call returns a new prompt without repeating AI or transcript writes. Logs are filtered by BSON expiry even before physical TTL deletion.

## WhatsApp

All replicas must share the platform Mongo database, signing configuration and synchronized clocks. The application database role must be allowed to create indexes. The platform and clinic socket groups each elect a host with a 30-second lease. Replicas forward commands via encrypted, single-claim jobs expiring after 15 seconds. Do not retry an uncertain send automatically. A replacement disconnect (440) disables the connection; check other linked installations before reconnecting manually. A lease prevents duplicate owners but cannot receive messages at zero running replicas. For continuous reception keep at least one instance running; no deployment or billing settings are changed here.

Clinic replies: 1000 incoming events/day, 60 messages/minute and 300 assistant turns/day per clinic, 12/hour per sender, 1000 characters per message. Requests need a unique doctor, unambiguous location and available scheduled slot. They expire in 30 days and do not reserve time. Reception confirms through normal appointment scheduling. Close the request to permit a new one.

Customer verification requires working SMTP, `WHATSAPP_OTP_HMAC_SECRET` and the central WhatsApp connection. Configure `AUTH_TRUSTED_PROXIES` only for actual reverse proxies. Email and WhatsApp have separate UTC fixed windows: 3/hour and 5/day per destination, 10/hour and 30/day per client IP, 500/day globally per channel. Limits count reservations, including uncertain sends.
