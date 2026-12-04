'use strict';

let accessToken = null;
let workspaces = null;
let workspacesExpiresAt = 0;
const TOKEN_EXPIRY_GRACE_MS = 30_000;
const WORKSPACE_CACHE_TTL_MS = 15_000;
const MAX_WORKSPACE_CACHE_BYTES = 128_000;

function isUsableAccessToken(token) {
  if (typeof token !== 'string' || token.length > 16_384) return false;
  const segments = token.split('.');
  if (segments.length !== 3 || !segments[1]) return false;

  try {
    const encoded = segments[1].replace(/-/gu, '+').replace(/_/gu, '/');
    const payload = JSON.parse(atob(encoded));
    return (
      Number.isFinite(payload.exp) &&
      payload.exp * 1000 > Date.now() + TOKEN_EXPIRY_GRACE_MS
    );
  } catch {
    return false;
  }
}

function isUsableWorkspacePayload(value) {
  if (!value || typeof value !== 'object') return false;
  const items = Array.isArray(value) ? value : value.items || value.data;
  if (!Array.isArray(items) || items.length > 500) return false;
  try {
    return JSON.stringify(value).length <= MAX_WORKSPACE_CACHE_BYTES;
  } catch {
    return false;
  }
}

self.onconnect = (event) => {
  const port = event.ports[0];
  if (!port) return;

  port.onmessage = (messageEvent) => {
    const message = messageEvent.data;
    if (!message || typeof message.requestId !== 'string') return;

    let response = { requestId: message.requestId, ok: true };
    if (message.type === 'get') {
      response.accessToken = isUsableAccessToken(accessToken) ? accessToken : null;
      if (!response.accessToken) accessToken = null;
    } else if (message.type === 'get-workspaces') {
      response.workspaces = workspacesExpiresAt > Date.now() ? workspaces : null;
      if (!response.workspaces) {
        workspaces = null;
        workspacesExpiresAt = 0;
      }
    } else if (message.type === 'set') {
      accessToken = isUsableAccessToken(message.token) ? message.token : null;
    } else if (message.type === 'set-workspaces') {
      if (isUsableWorkspacePayload(message.workspaces)) {
        workspaces = message.workspaces;
        workspacesExpiresAt = Date.now() + WORKSPACE_CACHE_TTL_MS;
      }
    } else if (message.type === 'clear') {
      accessToken = null;
      workspaces = null;
      workspacesExpiresAt = 0;
    } else if (message.type === 'clear-workspaces') {
      workspaces = null;
      workspacesExpiresAt = 0;
    } else {
      response = { requestId: message.requestId, ok: false };
    }

    port.postMessage(response);
  };
  port.start?.();
};
