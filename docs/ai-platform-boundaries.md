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

- Provider selection is represented by an adapter contract. OpenAI-compatible
  hosted models and a loopback-only Ollama adapter are supported.
- Both adapters are inactive unless their server-side enablement and required
  secret configuration are present. Provider credentials are never stored in
  tenant records, returned by APIs, or written to logs.
- The selected source is `thanarh/ai-platformcore-thanarahsystem`. Only its
  bilingual response profile and local Ollama `/api/chat` contract are adapted
  through the existing isolated runtime. The standalone FastAPI application,
  its database, web search, memory, voice, hosted-provider registry, and
  Thanarah Core adapter are not imported.
- The Ollama destination is fixed to `127.0.0.1:11434`; callers cannot select
  another host. Platform instructions remain ahead of the source style profile.
- The adapter is opt-in and fails closed. This workspace has no Ollama binary
  or model installed, so local inference has not been demonstrated. Adapter
  tests use synthetic inputs and a mocked local response; they do not claim live
  model output.
- No live provider is selected or enabled by this change. Synthetic acceptance
  tests use a deterministic test runtime, not a live model. No real patient data
  is used. The admin interface and API warn against entering patient information.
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
  financial cost remains unavailable until an approved provider/model and its
  pricing are configured.

## Deferred boundary

Live voice and WhatsApp providers, accepted external webhooks, patient-data
inference, vector embeddings, and hosted-provider activation remain disabled.
The tenant communications foundation supports consent, retention, synthetic
simulation, normalized status storage, and a fail-closed webhook adapter
contract, but it does not send messages, place calls, run retries, or perform
handoff actions. See `docs/communications-boundaries.md` for its release gates.
