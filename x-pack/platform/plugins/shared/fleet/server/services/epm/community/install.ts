/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import type { PackageInstallContext } from '../../../../common/types';

import { appContextService } from '../../app_context';
import { generatePackageInfoFromArchiveBuffer, unpackBufferToAssetsMap } from '../archive';

import { GoProxyClient } from '../registry/goproxy';

import { rewriteGoModuleZip, extractFileFromGoModuleZip } from './archive';
import { validateManifest } from './validation';

export interface CommunityInstallParams {
  modulePath: string;
  version: string;
  communityProxyUrl?: string;
}

/**
 * Fetches a community package from the Go module proxy, validates its manifest,
 * rewrites the zip to Fleet's expected format, and returns a PackageInstallContext
 * ready for the existing install state machine.
 */
export async function fetchCommunityPackage(
  params: CommunityInstallParams
): Promise<PackageInstallContext> {
  const { modulePath, version } = params;
  const logger = appContextService.getLogger();

  const proxyUrl =
    params.communityProxyUrl ||
    appContextService.getConfig()?.communityProxyUrl ||
    'https://proxy.golang.org';

  const client = new GoProxyClient(proxyUrl);

  logger.info(`Fetching community package ${modulePath}@${version} from ${proxyUrl}`);

  const zipBuffer = await client.getZip(modulePath, version);

  const manifestBuffer = await extractFileFromGoModuleZip(
    zipBuffer,
    modulePath,
    version,
    'manifest.yml'
  );
  if (!manifestBuffer) {
    throw new Error(
      `Community package ${modulePath}@${version} does not contain a manifest.yml`
    );
  }

  const manifestContent = manifestBuffer.toString('utf8');
  const validationResult = validateManifest(manifestContent);
  if (!validationResult.valid) {
    throw new Error(
      `Community package ${modulePath}@${version} failed validation:\n${validationResult.errors.join('\n')}`
    );
  }

  const packageName = validationResult.manifest!.name!;

  const rewrittenZip = await rewriteGoModuleZip(
    zipBuffer,
    modulePath,
    version,
    packageName
  );

  const { packageInfo } = await generatePackageInfoFromArchiveBuffer(
    rewrittenZip,
    'application/zip'
  );

  const { paths, archiveIterator } = await unpackBufferToAssetsMap({
    contentType: 'application/zip',
    archiveBuffer: rewrittenZip,
    useStreaming: false,
  });

  return {
    packageInfo,
    paths,
    archiveIterator,
  };
}
