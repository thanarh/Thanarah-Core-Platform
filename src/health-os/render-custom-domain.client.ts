import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ConfigService } from '../config/config.service';

const renderDomainSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  verificationStatus: z.enum(['verified', 'unverified']),
});

export type RenderCustomDomainStatus = 'NOT_CONFIGURED' | 'PENDING_DNS' | 'VERIFIED' | 'ERROR';

export interface RenderCustomDomainResult {
  status: RenderCustomDomainStatus;
  domainId: string | null;
  serviceHostname: string | null;
  errorCode: string | null;
}

class RenderApiError extends Error {
  constructor(
    readonly status: number | null,
    readonly code: string,
  ) {
    super(code);
  }
}

@Injectable()
export class RenderCustomDomainClient {
  constructor(private readonly config: ConfigService) {}

  async attachAndVerify(domainName: string): Promise<RenderCustomDomainResult> {
    const apiKey = this.config.renderApiKey.trim();
    const serviceId = this.config.renderServiceId.trim();
    if (!apiKey || !serviceId) {
      return {
        status: 'NOT_CONFIGURED',
        domainId: null,
        serviceHostname: null,
        errorCode: null,
      };
    }

    try {
      const service = await this.request(
        'GET',
        `/services/${encodeURIComponent(serviceId)}`,
        apiKey,
      );
      const serviceHostname = this.serviceHostname(service);
      let renderDomain = await this.getDomain(serviceId, domainName, apiKey);
      if (!renderDomain) {
        try {
          const created = await this.request(
            'POST',
            `/services/${encodeURIComponent(serviceId)}/custom-domains`,
            apiKey,
            { name: domainName },
          );
          renderDomain = this.parseDomain(created, domainName);
        } catch (error) {
          if (!(error instanceof RenderApiError) || error.status !== 409) throw error;
          renderDomain = await this.getDomain(serviceId, domainName, apiKey);
          if (!renderDomain) throw error;
        }
      }

      if (renderDomain.verificationStatus === 'verified') {
        return {
          status: 'VERIFIED',
          domainId: renderDomain.id,
          serviceHostname,
          errorCode: null,
        };
      }

      try {
        const verified = await this.request(
          'POST',
          `/services/${encodeURIComponent(serviceId)}/custom-domains/${encodeURIComponent(domainName)}/verify`,
          apiKey,
        );
        const verifiedDomain =
          verified === null
            ? await this.getDomain(serviceId, domainName, apiKey)
            : this.parseDomain(verified, domainName);
        return {
          status: verifiedDomain?.verificationStatus === 'verified' ? 'VERIFIED' : 'PENDING_DNS',
          domainId: verifiedDomain?.id ?? renderDomain.id,
          serviceHostname,
          errorCode: null,
        };
      } catch (error) {
        if (error instanceof RenderApiError && (error.status === 400 || error.status === 409)) {
          return {
            status: 'PENDING_DNS',
            domainId: renderDomain.id,
            serviceHostname,
            errorCode: null,
          };
        }
        throw error;
      }
    } catch (error) {
      const errorCode =
        error instanceof RenderApiError && error.status === 401
          ? 'RENDER_AUTH_FAILED'
          : error instanceof RenderApiError && error.status === 402
            ? 'RENDER_BILLING_REQUIRED'
            : error instanceof RenderApiError && error.status === 403
              ? 'RENDER_ACCESS_DENIED'
              : error instanceof RenderApiError && error.status === 429
                ? 'RENDER_RATE_LIMITED'
                : 'RENDER_UNAVAILABLE';
      return {
        status: 'ERROR',
        domainId: null,
        serviceHostname: null,
        errorCode,
      };
    }
  }

  private async getDomain(
    serviceId: string,
    domainName: string,
    apiKey: string,
  ): Promise<z.infer<typeof renderDomainSchema> | null> {
    try {
      const result = await this.request(
        'GET',
        `/services/${encodeURIComponent(serviceId)}/custom-domains/${encodeURIComponent(domainName)}`,
        apiKey,
      );
      return this.parseDomain(result, domainName);
    } catch (error) {
      if (error instanceof RenderApiError && error.status === 404) return null;
      throw error;
    }
  }

  private parseDomain(value: unknown, expectedName: string): z.infer<typeof renderDomainSchema> {
    const candidate = Array.isArray(value)
      ? value.find(
          (item) =>
            item && typeof item === 'object' && 'name' in item && item.name === expectedName,
        )
      : value;
    const parsed = renderDomainSchema.safeParse(candidate);
    if (!parsed.success || parsed.data.name.toLowerCase() !== expectedName.toLowerCase()) {
      throw new RenderApiError(null, 'RENDER_INVALID_RESPONSE');
    }
    return parsed.data;
  }

  private serviceHostname(value: unknown): string {
    if (!value || typeof value !== 'object' || !('serviceDetails' in value)) {
      throw new RenderApiError(null, 'RENDER_INVALID_RESPONSE');
    }
    const details = value.serviceDetails;
    if (
      !details ||
      typeof details !== 'object' ||
      !('url' in details) ||
      typeof details.url !== 'string'
    ) {
      throw new RenderApiError(null, 'RENDER_INVALID_RESPONSE');
    }
    let parsed: URL;
    try {
      parsed = new URL(details.url);
    } catch {
      throw new RenderApiError(null, 'RENDER_INVALID_RESPONSE');
    }
    const hostname = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      !hostname.endsWith('.onrender.com')
    ) {
      throw new RenderApiError(null, 'RENDER_INVALID_RESPONSE');
    }
    return hostname;
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    apiKey: string,
    body?: Record<string, string>,
  ): Promise<unknown | null> {
    let response: Response;
    try {
      response = await fetch(`https://api.render.com/v1${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new RenderApiError(null, 'RENDER_NETWORK_ERROR');
    }

    if (response.status === 404) throw new RenderApiError(404, 'RENDER_NOT_FOUND');
    if (!response.ok) throw new RenderApiError(response.status, 'RENDER_HTTP_ERROR');
    if (response.status === 204) return null;

    let text: string;
    try {
      text = await response.text();
    } catch {
      throw new RenderApiError(null, 'RENDER_INVALID_RESPONSE');
    }
    if (!text || text.length > 64_000) throw new RenderApiError(null, 'RENDER_INVALID_RESPONSE');
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new RenderApiError(null, 'RENDER_INVALID_RESPONSE');
    }
  }
}
