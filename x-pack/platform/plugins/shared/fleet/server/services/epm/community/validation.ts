/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import { parse } from 'yaml';
import semverSatisfies from 'semver/functions/satisfies';

import { appContextService } from '../../app_context';

const VALID_NAME_PATTERN = /^[a-z][a-z0-9_]{0,100}$/;
const VALID_FORMAT_VERSIONS = ['1.0.0', '2.0.0', '3.0.0', '3.1.0', '3.2.0', '3.3.0'];

interface ManifestFields {
  format_version?: string;
  name?: string;
  version?: string;
  title?: string;
  description?: string;
  type?: string;
  owner?: { github?: string; type?: string };
  conditions?: {
    kibana?: { version?: string };
    agent?: { version?: string };
  };
}

export interface ManifestValidationResult {
  valid: boolean;
  errors: string[];
  manifest?: ManifestFields;
}

export function validateManifest(manifestContent: string): ManifestValidationResult {
  const errors: string[] = [];

  let manifest: ManifestFields;
  try {
    manifest = parse(manifestContent) as ManifestFields;
  } catch (e) {
    return { valid: false, errors: [`manifest.yml is not valid YAML: ${e.message}`] };
  }

  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, errors: ['manifest.yml is empty or not an object'] };
  }

  if (!manifest.format_version) {
    errors.push('missing required field: format_version');
  } else if (!VALID_FORMAT_VERSIONS.some((v) => manifest.format_version!.startsWith(v.split('.')[0]!))) {
    errors.push(`unsupported format_version: ${manifest.format_version}`);
  }

  if (!manifest.name) {
    errors.push('missing required field: name');
  } else if (!VALID_NAME_PATTERN.test(manifest.name)) {
    errors.push(
      `invalid name "${manifest.name}": must match ${VALID_NAME_PATTERN}`
    );
  }

  if (!manifest.version) {
    errors.push('missing required field: version');
  }

  if (!manifest.title) {
    errors.push('missing required field: title');
  }

  if (!manifest.description) {
    errors.push('missing required field: description');
  }

  if (!manifest.type) {
    errors.push('missing required field: type');
  }

  if (manifest.conditions?.kibana?.version) {
    const kibanaVersion = appContextService.getKibanaVersion();
    const constraint = manifest.conditions.kibana.version;
    try {
      if (!semverSatisfies(kibanaVersion, constraint)) {
        errors.push(
          `conditions.kibana.version "${constraint}" is not satisfiable by running Kibana ${kibanaVersion}`
        );
      }
    } catch {
      errors.push(`conditions.kibana.version "${constraint}" is not a valid semver range`);
    }
  }

  return { valid: errors.length === 0, errors, manifest };
}
