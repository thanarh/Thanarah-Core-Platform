import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { MongoClient } from 'mongodb';
import type { ClientSession, Db, MongoClientOptions } from 'mongodb';
import { ConfigService } from '../config/config.service';
import { isValidTenantMongoDatabaseName } from './tenant-mongo.constants';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
  toTenantStorageError,
} from './tenant-storage.errors';
import type { TenantStorageTargetRecord } from './tenant-storage.registry.contract';

export const TENANT_MONGO_CLIENT_FACTORY = Symbol('TENANT_MONGO_CLIENT_FACTORY');
export const MAX_TENANT_MONGO_CLIENTS = 4;

export interface TenantMongoClient {
  connect(): Promise<unknown>;
  db(databaseName: string): Db;
  startSession?(): ClientSession;
  close(force?: boolean): Promise<void>;
}

export interface TenantMongoClientFactory {
  create(uri: string, options: MongoClientOptions): TenantMongoClient;
}

@Injectable()
export class OfficialTenantMongoClientFactory implements TenantMongoClientFactory {
  create(uri: string, options: MongoClientOptions): TenantMongoClient {
    return new MongoClient(uri, options);
  }
}

/**
 * Reuses a bounded set of official MongoDB clients by connection reference.
 * One client is shared across tenant databases on the same physical cluster.
 */
@Injectable()
export class TenantMongoClientManager implements OnApplicationShutdown {
  private readonly clients = new Map<string, Promise<TenantMongoClient>>();

  constructor(
    private readonly config: ConfigService,
    @Inject(TENANT_MONGO_CLIENT_FACTORY)
    private readonly factory: TenantMongoClientFactory,
  ) {}

  async getDatabase(target: TenantStorageTargetRecord): Promise<Db> {
    if (
      target.provider !== 'MONGODB' ||
      target.connectionReference !== 'primary' ||
      !isValidTenantMongoDatabaseName(target.databaseName)
    ) {
      throw new TenantStorageNotConfiguredError();
    }

    const shared = this.config.tenantStorageLayout === 'shared';
    const uri = (shared ? this.config.platformMongoUri : this.config.tenantStorageMongoUri).trim();
    if (!uri) throw new TenantStorageNotConfiguredError();
    // Shared layout maps every tenant's registry target to the central platform database.
    const databaseName = shared ? this.config.platformMongoDatabase.trim() : target.databaseName;
    if (!isValidTenantMongoDatabaseName(databaseName)) {
      throw new TenantStorageNotConfiguredError();
    }

    const client = await this.getClient(target.connectionReference, uri);
    try {
      return client.db(databaseName);
    } catch (error) {
      throw toTenantStorageError(error, 'tenant_database_access');
    }
  }

  async withTransaction<T>(
    target: TenantStorageTargetRecord,
    operation: (database: Db, session: ClientSession) => Promise<T>,
  ): Promise<T> {
    const database = await this.getDatabase(target);
    const shared = this.config.tenantStorageLayout === 'shared';
    const uri = (shared ? this.config.platformMongoUri : this.config.tenantStorageMongoUri).trim();
    if (!uri) throw new TenantStorageNotConfiguredError();
    const client = await this.getClient(target.connectionReference, uri);
    const session = client.startSession?.();
    if (!session) throw new TenantStorageUnavailableError();
    try {
      let result: T;
      await session.withTransaction(async () => {
        result = await operation(database, session);
        return result;
      });
      return result!;
    } finally {
      await session.endSession();
    }
  }

  async checkReadiness(): Promise<boolean> {
    const shared = this.config.tenantStorageLayout === 'shared';
    const uri = (shared ? this.config.platformMongoUri : this.config.tenantStorageMongoUri).trim();
    const databaseName = shared ? this.config.platformMongoDatabase.trim() : 'admin';
    if (!uri || (shared && !isValidTenantMongoDatabaseName(databaseName))) return false;

    try {
      const client = await this.getClient('primary', uri);
      await client.db(databaseName).command({ ping: 1 });
      return true;
    } catch {
      return false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    const clients = [...this.clients.values()];
    this.clients.clear();
    await Promise.allSettled(
      clients.map(async (clientPromise) => {
        const client = await clientPromise;
        await client.close();
      }),
    );
  }

  private async getClient(reference: string, uri: string): Promise<TenantMongoClient> {
    let clientPromise = this.clients.get(reference);
    if (!clientPromise) {
      if (this.clients.size >= MAX_TENANT_MONGO_CLIENTS) {
        throw new TenantStorageUnavailableError();
      }

      let client: TenantMongoClient;
      try {
        client = this.factory.create(uri, {
          appName: 'thanarah-tenant-storage',
          maxPoolSize: 20,
          minPoolSize: 0,
          maxIdleTimeMS: 60_000,
          connectTimeoutMS: 5_000,
          serverSelectionTimeoutMS: 5_000,
          retryWrites: true,
          monitorCommands: false,
        });
      } catch (error) {
        throw toTenantStorageError(error, 'tenant_client_create');
      }

      clientPromise = client
        .connect()
        .then(() => client)
        .catch(async (error: unknown) => {
          if (this.clients.get(reference) === clientPromise) this.clients.delete(reference);
          await client.close(true).catch(() => undefined);
          throw toTenantStorageError(error, 'tenant_mongo_connect');
        });
      this.clients.set(reference, clientPromise);
    }

    return clientPromise;
  }
}
