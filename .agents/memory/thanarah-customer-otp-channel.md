---
name: Customer account OTP channel
description: The approved WhatsApp channel and safety constraints for customer-journey phone verification.
---

Customer-journey phone verification sends OTP through Thanarah's central platform WhatsApp Baileys connection, not the tenant-specific clinic WhatsApp number and not the QIROX patient-portal OTP integration. On 2026-12-22, the owner approved real production OTP delivery through that central channel. The app must fail closed when the central channel is not connected, require the customer's explicit consent, and mark a phone verified only after the customer submits the correct code. Do not claim delivery from a successful send call.

**Why:** The customer signup OTP path previously called a separate Thanarah API requiring an unconfigured `THANARAH_API_KEY`, while the connected platform Baileys and QIROX patient-portal integration were separate channels.

**How to apply:** Preserve the channel boundaries. Use `PlatformWhatsAppBaileysService` for customer-journey OTP; keep QIROX restricted to the patient portal's development flow. Protect send retries against duplicate messages when a Baileys send outcome is uncertain. Production code publication still requires its own approval.

On 2026-12-26 the owner also asked for this central channel to send sign-in codes to
a clinic site's own customers (phone OTP, or email and password), with one sign-in
page for customers and staff. Those customer sessions grant no staff access.
