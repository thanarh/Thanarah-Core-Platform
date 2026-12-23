export class PlatformMongoNotConfiguredError extends Error {
  constructor() {
    super('Platform MongoDB is not configured');
    this.name = 'PlatformMongoNotConfiguredError';
  }
}

export interface PlatformMongoFailureDiagnostic {
  stage: string;
  errorType: string;
  errorCode?: string | number;
}

export class PlatformMongoUnavailableError extends Error {
  constructor(readonly diagnostic?: PlatformMongoFailureDiagnostic) {
    super('Platform storage is unavailable');
    this.name = 'PlatformMongoUnavailableError';
  }
}

export function platformMongoFailureDiagnostic(
  error: unknown,
  stage: string,
): PlatformMongoFailureDiagnostic {
  if (error instanceof PlatformMongoUnavailableError && error.diagnostic) {
    return error.diagnostic;
  }
  const errorType =
    error instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,63}$/u.test(error.name)
      ? error.name
      : 'UnknownError';
  if (error instanceof Error && 'code' in error) {
    const code = (error as Error & { code?: unknown }).code;
    if (
      (typeof code === 'string' && /^[A-Z0-9_-]{1,32}$/u.test(code)) ||
      (typeof code === 'number' && Number.isSafeInteger(code))
    ) {
      return { stage, errorType, errorCode: code };
    }
  }
  return { stage, errorType };
}

export class PlatformDocumentValidationError extends Error {
  constructor() {
    super('Platform document validation failed');
    this.name = 'PlatformDocumentValidationError';
  }
}

export class PlatformDocumentConflictError extends Error {
  constructor() {
    super('Platform document conflicts with an existing record');
    this.name = 'PlatformDocumentConflictError';
  }
}
