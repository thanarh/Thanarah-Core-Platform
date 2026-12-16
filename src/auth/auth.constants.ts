export const IS_PUBLIC_KEY = 'auth:is-public';
export const REQUIRED_PERMISSIONS_KEY = 'auth:required-permissions';
export const JWT_ISSUER = 'thanarah';
export const JWT_AUDIENCE = 'thanarah-platform';

export const AUTH_REVOCATION_REASONS = {
  USER_LOGOUT: 'USER_LOGOUT',
  USER_LOGOUT_ALL: 'USER_LOGOUT_ALL',
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',
} as const;
