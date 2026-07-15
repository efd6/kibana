/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import { validateManifest } from './validation';

jest.mock('../../app_context', () => ({
  appContextService: {
    getKibanaVersion: () => '9.1.0',
  },
}));

const VALID_MANIFEST = `
format_version: "3.3.0"
name: oregon
title: Oregon Trail
version: "1.0.0"
description: A sample integration.
type: integration
owner:
  github: efd6
  type: community
`;

describe('validateManifest', () => {
  it('accepts a valid manifest', () => {
    const result = validateManifest(VALID_MANIFEST);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('rejects invalid YAML', () => {
    const result = validateManifest('{ invalid: yaml: content');
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('not valid YAML');
  });

  it('rejects missing name', () => {
    const manifest = VALID_MANIFEST.replace('name: oregon', '');
    const result = validateManifest(manifest);
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('missing required field: name');
  });

  it('rejects invalid name format', () => {
    const manifest = VALID_MANIFEST.replace('name: oregon', 'name: Oregon-Trail');
    const result = validateManifest(manifest);
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('invalid name');
  });

  it('rejects missing version', () => {
    const manifest = VALID_MANIFEST.replace('version: "1.0.0"', '');
    const result = validateManifest(manifest);
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('missing required field: version');
  });

  it('rejects missing title', () => {
    const manifest = VALID_MANIFEST.replace('title: Oregon Trail', '');
    const result = validateManifest(manifest);
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('missing required field: title');
  });

  it('reports multiple errors at once', () => {
    const result = validateManifest('format_version: "3.0.0"');
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(1);
  });

  it('rejects unsatisfiable kibana version constraint', () => {
    const manifest = `${VALID_MANIFEST}
conditions:
  kibana:
    version: "^7.0.0"
`;
    const result = validateManifest(manifest);
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('not satisfiable');
  });

  it('accepts satisfiable kibana version constraint', () => {
    const manifest = `${VALID_MANIFEST}
conditions:
  kibana:
    version: "^9.0.0"
`;
    const result = validateManifest(manifest);
    expect(result.valid).toBe(true);
  });
});
