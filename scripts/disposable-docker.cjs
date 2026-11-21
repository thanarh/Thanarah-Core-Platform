'use strict';

const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

const REQUIRED_DOCKER_HOST = 'unix:///var/run/docker.sock';

function assertDockerHost() {
  if (process.env.DOCKER_HOST !== REQUIRED_DOCKER_HOST) {
    throw new Error('Select the local Docker socket explicitly before running this test.');
  }
}

function redactSecrets(text, environment) {
  let safeText = String(text || '');
  for (const value of Object.values(environment)) {
    if (typeof value === 'string' && value.length >= 4) {
      safeText = safeText.split(value).join('[redacted]');
    }
  }
  return safeText.trim();
}

function runDocker(args, environment = {}, { includeStderr = false } = {}) {
  assertDockerHost();
  const result = spawnSync('docker', args, {
    encoding: 'utf8',
    env: { ...process.env, ...environment },
    maxBuffer: 64 * 1024 * 1024,
    timeout: 180_000,
  });
  if (result.error || result.status !== 0) {
    const details = redactSecrets(result.stderr, environment).slice(0, 500);
    throw new Error(
      `Disposable Docker ${args[0]} operation failed${details ? `: ${details}` : ''}`,
    );
  }
  return includeStderr ? `${result.stdout || ''}${result.stderr || ''}` : result.stdout || '';
}

class DisposableDockerContainer {
  constructor({
    image,
    name = `thanarah-test-${randomUUID().replaceAll('-', '').slice(0, 16)}`,
    environment = {},
    ports = [],
    network,
    entrypoint,
    command = [],
    extraHosts = [],
  }) {
    if (!image) throw new Error('A Docker image is required for the disposable test container.');
    if (network && network !== 'host') {
      throw new Error('Disposable test containers may only use the local host network.');
    }
    this.image = image;
    this.name = name;
    this.environment = environment;
    this.ports = ports;
    this.network = network;
    this.entrypoint = entrypoint;
    this.command = command;
    this.extraHosts = extraHosts;
    this.containerId = undefined;
  }

  create() {
    if (this.containerId) return this.containerId;

    const args = ['create', '--name', this.name, '--label', 'thanarah.disposable-test=true'];
    for (const port of this.ports) {
      args.push('--publish', `127.0.0.1::${port}`);
    }
    if (this.network) args.push('--network', this.network);
    for (const name of Object.keys(this.environment)) {
      args.push('--env', name);
    }
    for (const host of this.extraHosts) {
      args.push('--add-host', host);
    }
    if (this.entrypoint) {
      args.push('--entrypoint', this.entrypoint);
    }
    args.push(this.image, ...this.command);

    this.containerId = runDocker(args, this.environment).trim();
    if (!this.containerId) {
      throw new Error(`Disposable Docker container was not created (${this.image}).`);
    }
    return this.containerId;
  }

  async start({ waitForLog, startupTimeoutMs = 120_000 } = {}) {
    this.create();
    runDocker(['start', this.containerId], this.environment);

    try {
      if (waitForLog) await this.waitForLog(waitForLog, startupTimeoutMs);
      return this;
    } catch (error) {
      await this.stop().catch(() => undefined);
      throw error;
    }
  }

  async waitForLog(pattern, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const output = runDocker(['logs', '--tail', '200', this.containerId], this.environment, {
        includeStderr: true,
      });
      pattern.lastIndex = 0;
      if (pattern.test(output)) return;

      const status = runDocker(
        ['inspect', '--format', '{{.State.Status}}', this.containerId],
        this.environment,
      ).trim();
      if (status !== 'running') {
        throw new Error(`Disposable Docker container exited before readiness (${this.image}).`);
      }
      await delay(400);
    }
    throw new Error(`Disposable Docker container readiness timed out (${this.image}).`);
  }

  getHost() {
    return '127.0.0.1';
  }

  getMappedPort(containerPort) {
    if (!this.containerId) throw new Error('The disposable Docker container has not been created.');
    const mapping = runDocker(
      ['port', this.containerId, `${containerPort}/tcp`],
      this.environment,
    ).trim();
    const port = Number(mapping.match(/:(\d+)\s*$/)?.[1]);
    if (!Number.isInteger(port) || port < 1) {
      throw new Error(`Docker did not publish container port ${containerPort}.`);
    }
    return port;
  }

  async copyFromContainer(sourcePath, targetPath) {
    if (!this.containerId) throw new Error('The disposable Docker container has not been created.');
    runDocker(['cp', `${this.containerId}:${sourcePath}`, targetPath], this.environment);
  }

  async copyToContainer(sourcePath, targetPath) {
    if (!this.containerId) throw new Error('The disposable Docker container has not been created.');
    runDocker(['cp', sourcePath, `${this.containerId}:${targetPath}`], this.environment);
  }

  async stop() {
    if (!this.containerId) return;
    const containerId = this.containerId;
    try {
      runDocker(['rm', '--force', containerId], this.environment);
    } catch (error) {
      if (!/no such container/i.test(error.message)) throw error;
    }
    this.containerId = undefined;
  }
}

module.exports = { DisposableDockerContainer };
