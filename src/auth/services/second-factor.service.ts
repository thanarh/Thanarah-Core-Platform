import { Injectable } from '@nestjs/common';
import type { PlatformLoginUserRecord } from '../../persistence/platform-persistence.ports';
import { AuthenticationError } from '../errors/auth.errors';

export type FactorInput = { factorCode?: string; setupId?: string };

const disabled = () =>
  new AuthenticationError('AUTH_MFA_DISABLED', 'المصادقة الثنائية معطلة.');

/**
 * Second-factor enforcement is disabled globally at the product owner's request.
 * Existing factor and recovery records are intentionally left untouched.
 */
@Injectable()
export class SecondFactorService {
  async login(record: PlatformLoginUserRecord, _input: FactorInput = {}) {
    return { version: record.tokenVersion, at: null };
  }

  async bind(
    _userId: string,
    _sessionId: string,
    _proof: { version: number; at: Date | null },
    _expiresAt: Date,
  ): Promise<void> {
    return;
  }

  async assert(
    _userId: string,
    _sessionId: string,
    _version: number,
    _write: boolean,
  ): Promise<void> {
    return;
  }

  async prepare(
    _record: PlatformLoginUserRecord,
    _grant: string,
  ): Promise<never> {
    throw disabled();
  }

  async stepUp(
    _userId: string,
    _sessionId: string,
    _version: number,
    _code: string,
  ): Promise<never> {
    throw disabled();
  }
}
