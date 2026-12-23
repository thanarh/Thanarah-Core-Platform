import { ServiceUnavailableException } from '@nestjs/common';

export class TenantStorageNotConfiguredError extends ServiceUnavailableException {
  constructor() {
    super({
      code: 'TENANT_STORAGE_NOT_CONFIGURED',
      message: 'Tenant storage is not configured',
    });
  }
}

export class TenantStorageUnavailableError extends ServiceUnavailableException {
  constructor(readonly diagnostic?: TenantStorageFailureDiagnostic) {
    super({
      code: 'TENANT_STORAGE_UNAVAILABLE',
      message: 'Tenant storage is currently unavailable',
    });
  }
}

export interface TenantStorageFailureDiagnostic {
  stage: string;
  errorType: string;
  errorCode?: string | number;
}

export function toTenantStorageError(
  error: unknown,
  stage = 'tenant_storage_operation',
): TenantStorageNotConfiguredError | TenantStorageUnavailableError {
  if (error instanceof TenantStorageNotConfiguredError) return error;
  if (error instanceof TenantStorageUnavailableError && error.diagnostic) return error;
  const inherited = safeDiagnostic(error);
  if (inherited) return new TenantStorageUnavailableError(inherited);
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
      return new TenantStorageUnavailableError({ stage, errorType, errorCode: code });
    }
  }
  return new TenantStorageUnavailableError({ stage, errorType });
}

function safeDiagnostic(error: unknown): TenantStorageFailureDiagnostic | undefined {
  if (!(error instanceof Error) || !('diagnostic' in error)) return undefined;
  const diagnostic = (error as Error & { diagnostic?: unknown }).diagnostic;
  if (
    typeof diagnostic !== 'object' ||
    diagnostic === null ||
    !('stage' in diagnostic) ||
    typeof diagnostic.stage !== 'string' ||
    !/^[a-z][a-z0-9_]{0,63}$/u.test(diagnostic.stage) ||
    !('errorType' in diagnostic) ||
    typeof diagnostic.errorType !== 'string' ||
    !/^[A-Za-z][A-Za-z0-9]{0,63}$/u.test(diagnostic.errorType)
  ) {
    return undefined;
  }
  const result: TenantStorageFailureDiagnostic = {
    stage: diagnostic.stage,
    errorType: diagnostic.errorType,
  };
  if (
    'errorCode' in diagnostic &&
    ((typeof diagnostic.errorCode === 'string' &&
      /^[A-Z0-9_-]{1,32}$/u.test(diagnostic.errorCode)) ||
      (typeof diagnostic.errorCode === 'number' && Number.isSafeInteger(diagnostic.errorCode)))
  ) {
    result.errorCode = diagnostic.errorCode;
  }
  return result;
}
