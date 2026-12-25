# Thanarah AI Platform Boundaries

## Decision

The NestJS application remains the authenticated control plane. AI inference runs
in a separately managed Node.js child process connected to Nest through a narrow
request/response interface. The runtime receives no database connection
variables, does not import clinical repositories, and cannot select or execute
arbitrary tools.

This keeps the current single-deployment setup while separating model execution
from clinical business logic. A future deployment may move the runtime behind a
private service transport without changing the model-provider or inference
contracts.

## Tenant data and access

- Nest derives tenant scope from the existing authenticated membership guards.
- Tenant agents, knowledge sources, budgets, and redacted usage records use the
  tenant storage boundary and tenant MongoDB placement. No caller-supplied
  database name or connection string is accepted.
- The runtime receives only the agent configuration, user-provided test text,
  and tenant-scoped knowledge snippets selected by the control plane.
- Medical operations remain unavailable to AI agents until a separately
  authorized Thanarah service is registered as a narrowly scoped tool.
- SQL, MongoDB, arbitrary query, and free-form webhook tools are never exposed.

## Assistant audiences and permissions

- Agents have one server-validated type: account manager, technical support,
  clinic, or patient. Knowledge sources are scoped to one tenant and assigned
  either to one assistant type or explicitly shared within that same tenant.
- Retrieval filters by both trusted tenant ID and assistant audience. Existing
  agent records without a type are treated as clinic agents; existing knowledge
  records without an audience remain shared to preserve their previous
  tenant-local behavior.
- Running an agent requires the general `tenant.ai.run` permission and a
  matching assistant-specific permission. The `AI_OPERATOR` default is limited
  to the clinic assistant. Existing generic run grants remain clinic-only for
  compatibility. A user with both `tenant.ai.manage` and `tenant.ai.run` has an
  explicit administrative override for synthetic tests.
- The patient assistant is reachable only through the authenticated patient
  portal after the existing email-and-stored-phone OTP link has been verified.
  The portal constructs its own patient context; callers cannot supply a
  patient or agent ID, and no staff membership or tenant AI permission is used.
- Patient inference receives only the patient's logistics question and
  tenant-local `PATIENT` knowledge explicitly marked for the patient audience.
  Shared, legacy, clinic, and other-audience knowledge are excluded. The
  assistant has no patient repository, appointment, invoice, or medical tool;
  its fixed instructions and request scope allow general clinic logistics only.
  Personal data and obvious clinical questions are rejected, and clinical
  responses are replaced with a safe contact-the-clinic response.
- Patient-portal inference is disabled by default. The separate
  `AI_PATIENT_PORTAL_PRIVACY_APPROVED` setting defaults to `false` and must be
  enabled only after privacy approval; the selected provider must also pass its
  existing independent enablement and credential checks. No provider is enabled
  by this setting alone.
- The tool registry still exposes knowledge search only. No assistant can
  perform clinical, financial, scheduling, or account mutations.

## Model providers and privacy

- OpenAI is the selected inference provider. The runtime uses
  `OPENAI_API_KEY` from Replit/runtime secrets and defaults to `gpt-6.1-sol`
  (`OPENAI_MODEL` can override it). The key is never stored in tenant records,
  returned to the browser, or written to logs.
- The existing Thanarah integration at `THANARAH_API_BASE_URL` supports
  embedded-session bootstrap and WhatsApp messaging only; these routes are not
  an inference API. Do not reuse `THANARAH_API_KEY` or `THANARAH_EMBED_KEY` for
  model calls, and do not call Thanarah AI's unauthenticated internal FastAPI
  `/chat` route.
- The previously examined Thanarah AI source repository
  (`https://github.com/thanarh/ai-platformcore-thanarahsystem`) documents a
  tenant-authenticated `POST /api/ai/chat` route. It requires a conversation
  identifier and Thanarah AI tenant/user identity; its API keys are tenant-bound
  and need the `chat` scope. The internal FastAPI `/chat` route has no
  authentication and must not be exposed as the cross-platform integration.
  The current Thanarah Core and Thanarah AI tenant identities do not yet have a
  documented mapping, so this route is not a validated service-to-service
  contract and is not the selected inference provider.
- The Thanarah AI API returns the product alias `thanarah-intelligence`, not a
  stable underlying model ID. The checked source has conflicting model values:
  `qwen2.5:0.5b` as a local default, `qwen2.5:1.5b` in its local benchmark
  recommendation, and `qwen2.5:7b` in its Render manifest. That manifest also
  enables an OpenAI-compatible paid backend. The public service currently
  reports that it is suspended, so its active deployment configuration cannot
  be verified. These findings describe the prior Thanarah AI candidate only.
- The source stores chat messages in MongoDB without a documented expiry policy.
  Its persistent response cache stores a normalized query and answer for
  604,800 seconds (7 days); the in-memory response cache defaults to 21,600
  seconds (6 hours). These are implementation facts, not an approved retention
  policy. No authoritative Thanarah AI privacy, residency, or deletion terms
  were found.
- Thanarah AI's API has daily request/coin quotas, but these are product limits,
  not a documented monetary price for model inference. The local Ollama option
  has no per-token vendor charge, but the hosting cost is not established here.
  OpenAI is now the selected hosted model, but this application does not verify
  its production cost or enforce a monetary spending cap.
- The supplied draft package deck lists the WhatsApp "Smart Employee" at SAR
  299/month and voice AI as usage-based, but gives no model inference price,
  usage allowance, or overage rate. The deck labels its prices preliminary;
  package revenue is not the provider's inference cost.
- The supplied privacy-policy draft gives only general retention language and
  says storage location depends on the service/provider. It does not document
  OpenAI's processing, subprocessors, prompt retention, or inference region,
  and still contains legal-entity placeholders. It is not sufficient evidence
  to approve AI processing of health data.
- The hosted OpenAI adapter is enabled only when the secret is configured.
  Generic agent inference accepts synthetic test prompts only. Patient-portal
  inference is hard-disabled even if its legacy privacy flag is true; a flag is
  not a substitute for an approved provider contract, privacy, retention, and
  cost review. Selecting OpenAI does not authorize live customer or staff work.
- OpenAI API usage may incur charges. The platform's token budgets are not a
  monetary spending cap, and this application does not calculate provider
  charges. Configure provider limits and budgets before broader use.
- Provider credentials are never stored in tenant records, returned by APIs,
  or written to logs.
- The selected source is `thanarh/ai-platformcore-thanarahsystem`. Only its
  bilingual response profile and local Ollama `/api/chat` contract are adapted
  through the existing isolated runtime. The standalone FastAPI application,
  its database, web search, memory, voice, hosted-provider registry, and
  Thanarah Core adapter are not imported.
- The local Ollama adapter is self-hosted inference with Thanarah response
  behavior; it is not a connection to the hosted Thanarah AI service.
- The owner approved a temporary local synthetic evaluation using
  `qwen2.5:1.5b`, the local model recommended by the Thanarah source benchmark.
  One synthetic prompt succeeded through the existing Ollama adapter. This
  incurs no per-request model API charge and sends no prompt to an external
  inference provider; production compute cost remains unpriced. This is not
  approval to enable live or patient-data inference. Keep
  `AI_OLLAMA_ENABLED=false` outside isolated testing.
- The temporary evaluation did not persist its prompt or response. In the
  application path, audit and usage records contain operational metadata, not
  prompt or completion text. Local testing does not establish a production
  retention policy for any hosted OpenAI service.
- The Ollama destination is fixed to `127.0.0.1:11434`; callers cannot select
  another host. Platform instructions remain ahead of the source style profile.
- The adapter is opt-in and fails closed. This workspace has no Ollama binary
  or model installed, so local inference has not been demonstrated. Adapter
  tests use synthetic inputs and a mocked local response; they do not claim live
  model output.
- OpenAI becomes available when `OPENAI_API_KEY` is configured. Synthetic
  acceptance tests use a deterministic test runtime, not a live model. No real
  patient data is used. The admin interface and API warn against entering
  patient information.
- Telemetry records only tenant, agent, provider/model identifiers, token
  estimates, assistant type, inference duration, status, and timestamps;
  prompts, completions, and knowledge text are excluded.

## Knowledge retrieval and budgets

- The initial RAG implementation uses tenant-scoped text sources and local
  lexical ranking; it does not require a third-party vector database or
  embedding provider.
- Monthly token budgets and per-request input/output limits must be explicitly
  configured. An unconfigured or exhausted budget rejects inference.
- Provider errors fail closed, release reserved budget, and produce only
  redacted operational telemetry.
- Synthetic acceptance cases verify the expected tenant/audience source for all
  four assistant types, record input/output token estimates and model duration,
  and deny unauthorized personas. Token estimates are not a monetary cost;
  provider cost is not calculated by this application. OpenAI usage may incur
  charges outside the tenant token budget.

## Deferred boundary

Live voice and WhatsApp providers, accepted external webhooks, patient-data
inference, vector embeddings, and live customer/staff AI requests remain
disabled. OpenAI is available only for the existing synthetic agent-test path.
The tenant communications foundation supports consent, retention, synthetic
simulation, normalized status storage, and a fail-closed webhook adapter
contract, but it does not send messages, place calls, run retries, or perform
handoff actions. See `docs/communications-boundaries.md` for its release gates.

## Customer and staff workflow assistance

- Customer guidance runs as deterministic browser-side rules over the signed-in
  account response, the current order detail, and the public catalog. Package
  comparisons reject demo/request-only catalogs; profile gaps, required
  documents, and order status come from the existing account/order contracts.
  It does not send prompts, account fields, or documents to a model.
- Staff guidance uses order and inquiry record fields. Order summaries include
  the business name, package, required-document approval count, status, and
  assignment. Inquiry triage uses its recorded topic, status, package, and
  assignment; it does not analyze the free-text message. Neither helper reads
  clinical records or writes to a database.
- The staff queue uses status/assignment-based sorting only. Claim suggestions
  require the authenticated employee's explicit click and confirmation, then
  use the existing permission-checked, audited, idempotent customer service.
  Assignment, activation, legal terms, invoices, transfers, and other sensitive
  changes remain in their existing employee-reviewed forms.
- Customer remote-assistant bootstrap and patient-portal model inference fail
  closed regardless of configured embed keys or the legacy privacy flag.
  Customer assistance is available only through the deterministic workflow
  guide until independent approval reopens a specific model-backed contract.
- `npm run evaluate:ai-workflows` runs ten synthetic acceptance cases without
  model calls. The measured local run completed 10/10 cases (100% completion
  and 100% exact expected-output correctness), with zero failures, 0.246 ms p95 rule
  evaluation latency, zero external inference calls, and SAR 0 estimated paid
  inference cost. Hosting and engineering costs are not measured. This small
  synthetic suite is not an operational baseline, does not measure end-to-end
  user time, and does not establish a 90% production achievement.
