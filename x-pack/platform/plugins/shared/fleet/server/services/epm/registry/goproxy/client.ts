/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import fetch from 'node-fetch';
import type { RequestInit } from 'node-fetch';
import pRetry from 'p-retry';

import { appContextService } from '../../../app_context';

import { getProxyAgent, getRegistryProxyUrl } from '../proxy';
import type { Agent as HttpAgent } from 'http';
import type { Agent as HttpsAgent } from 'https';

import { escapeModulePath, escapeVersion } from './escape';
import type { GoProxyVersionInfo } from './types';

const DEFAULT_PROXY_URL = 'https://proxy.golang.org';

export class GoProxyClient {
  private readonly proxyUrl: string;

  constructor(proxyUrl?: string) {
    this.proxyUrl = (proxyUrl || DEFAULT_PROXY_URL).replace(/\/$/, '');
  }

  async listVersions(modulePath: string): Promise<string[]> {
    const url = `${this.proxyUrl}/${escapeModulePath(modulePath)}/@v/list`;
    const body = await this.fetchText(url);
    return body
      .split('\n')
      .map((v) => v.trim())
      .filter((v) => v.length > 0);
  }

  async getInfo(modulePath: string, version: string): Promise<GoProxyVersionInfo> {
    const url = `${this.proxyUrl}/${escapeModulePath(modulePath)}/@v/${escapeVersion(version)}.info`;
    const body = await this.fetchText(url);
    return JSON.parse(body) as GoProxyVersionInfo;
  }

  async getLatest(modulePath: string): Promise<GoProxyVersionInfo> {
    const url = `${this.proxyUrl}/${escapeModulePath(modulePath)}/@latest`;
    const body = await this.fetchText(url);
    return JSON.parse(body) as GoProxyVersionInfo;
  }

  async getZip(modulePath: string, version: string): Promise<Buffer> {
    const url = `${this.proxyUrl}/${escapeModulePath(modulePath)}/@v/${escapeVersion(version)}.zip`;
    const response = await this.fetchResponse(url);
    return await response.buffer();
  }

  private async fetchText(url: string): Promise<string> {
    const response = await this.fetchResponse(url);
    return await response.text();
  }

  private async fetchResponse(url: string) {
    const logger = appContextService.getLogger();

    const response = await pRetry(
      async () => {
        const res = await fetch(url, this.getFetchOptions(url));
        if (res.ok) {
          return res;
        }
        const message = `GOPROXY ${res.status} ${res.statusText} from ${url}`;
        if (res.status >= 500) {
          throw new Error(message);
        }
        throw new pRetry.AbortError(message);
      },
      {
        factor: 2,
        retries: 3,
        onFailedAttempt: (error) => {
          logger.debug(`GOPROXY fetch attempt failed: ${error.message}`);
        },
      }
    );
    return response;
  }

  private getFetchOptions(targetUrl: string): RequestInit | undefined {
    const options: RequestInit = {
      headers: {
        'User-Agent': `Kibana/${appContextService.getKibanaVersion()} fleet-community`,
      },
    };
    const registryProxyUrl = getRegistryProxyUrl();
    if (!registryProxyUrl) {
      return options;
    }
    options.agent = getProxyAgent({
      proxyUrl: registryProxyUrl,
      targetUrl,
    }) as unknown as HttpAgent | HttpsAgent;
    return options;
  }
}
