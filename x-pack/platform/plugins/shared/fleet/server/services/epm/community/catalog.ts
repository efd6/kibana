/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import { parse } from 'yaml';

import { appContextService } from '../../app_context';
import { GoProxyClient } from '../registry/goproxy';

import { extractFileFromGoModuleZip } from './archive';
import { validateManifest } from './validation';

export interface CommunityPackageEntry {
  modulePath: string;
  name: string;
  version: string;
  title: string;
  description: string;
  type: string;
  categories: string[];
  owner: { github?: string; type?: string };
  iconPath?: string;
}

class CommunityCatalogService {
  private packages: CommunityPackageEntry[] = [];
  private initialized = false;
  private initializing: Promise<void> | null = null;

  getPackages(): CommunityPackageEntry[] {
    return this.packages;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initializing) return this.initializing;

    this.initializing = this.doInitialize();
    await this.initializing;
    this.initializing = null;
  }

  private async doInitialize(): Promise<void> {
    const logger = appContextService.getLogger();
    const config = appContextService.getConfig();
    const modulePaths = config?.communityPackages ?? [];

    if (modulePaths.length === 0) {
      logger.debug('No community packages configured');
      this.initialized = true;
      return;
    }

    const proxyUrl = config?.communityProxyUrl || 'https://proxy.golang.org';
    const client = new GoProxyClient(proxyUrl);

    const resolved: CommunityPackageEntry[] = [];

    for (const modulePath of modulePaths) {
      try {
        const entry = await this.resolvePackage(client, modulePath);
        if (entry) {
          resolved.push(entry);
        }
      } catch (err) {
        logger.warn(`Failed to resolve community package ${modulePath}: ${err.message}`);
      }
    }

    this.packages = resolved;
    this.initialized = true;
    logger.info(`Community catalog initialized with ${resolved.length} packages`);
  }

  private async resolvePackage(
    client: GoProxyClient,
    modulePath: string
  ): Promise<CommunityPackageEntry | null> {
    const logger = appContextService.getLogger();

    const versions = await client.listVersions(modulePath);
    if (versions.length === 0) {
      logger.warn(`No versions found for community package ${modulePath}`);
      return null;
    }

    const latestVersion = versions[versions.length - 1]!;
    const zipBuffer = await client.getZip(modulePath, latestVersion);

    const manifestBuffer = await extractFileFromGoModuleZip(
      zipBuffer,
      modulePath,
      latestVersion,
      'manifest.yml'
    );
    if (!manifestBuffer) {
      logger.warn(`Community package ${modulePath}@${latestVersion} has no manifest.yml`);
      return null;
    }

    const manifestContent = manifestBuffer.toString('utf8');
    const validationResult = validateManifest(manifestContent);
    if (!validationResult.valid) {
      logger.warn(
        `Community package ${modulePath}@${latestVersion} failed validation: ${validationResult.errors.join(', ')}`
      );
      return null;
    }

    const fullManifest = parse(manifestContent) as Record<string, unknown>;
    const manifest = validationResult.manifest!;

    return {
      modulePath,
      name: manifest.name!,
      version: latestVersion.replace(/^v/, ''),
      title: (manifest.title as string) || manifest.name!,
      description: (manifest.description as string) || '',
      type: (manifest.type as string) || 'integration',
      categories: (fullManifest.categories as string[]) || [],
      owner: manifest.owner || { type: 'community' },
      iconPath: Array.isArray(fullManifest.icons)
        ? (fullManifest.icons[0] as { src?: string })?.src
        : undefined,
    };
  }

  /**
   * Returns the latest available version for a given module path.
   * Used by the upgrade check logic.
   */
  async getLatestVersion(modulePath: string): Promise<string | null> {
    const config = appContextService.getConfig();
    const proxyUrl = config?.communityProxyUrl || 'https://proxy.golang.org';
    const client = new GoProxyClient(proxyUrl);

    try {
      const versions = await client.listVersions(modulePath);
      if (versions.length === 0) return null;
      return versions[versions.length - 1]!.replace(/^v/, '');
    } catch {
      return null;
    }
  }

  /**
   * Returns all known versions for a module path.
   */
  async getVersions(modulePath: string): Promise<string[]> {
    const config = appContextService.getConfig();
    const proxyUrl = config?.communityProxyUrl || 'https://proxy.golang.org';
    const client = new GoProxyClient(proxyUrl);

    try {
      const versions = await client.listVersions(modulePath);
      return versions.map((v) => v.replace(/^v/, ''));
    } catch {
      return [];
    }
  }

  reset(): void {
    this.packages = [];
    this.initialized = false;
    this.initializing = null;
  }
}

export const communityCatalogService = new CommunityCatalogService();
