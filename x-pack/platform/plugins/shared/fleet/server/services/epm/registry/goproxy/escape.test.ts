/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import { escapeModulePath, escapeVersion } from './escape';

describe('GOPROXY path escaping', () => {
  it('leaves lowercase paths unchanged', () => {
    expect(escapeModulePath('github.com/efd6/oregon')).toBe('github.com/efd6/oregon');
  });

  it('escapes uppercase letters', () => {
    expect(escapeModulePath('github.com/Azure/go-sdk')).toBe('github.com/!azure/go-sdk');
  });

  it('escapes multiple uppercase letters', () => {
    expect(escapeModulePath('github.com/MyOrg/MyPackage')).toBe(
      'github.com/!my!org/!my!package'
    );
  });

  it('escapes versions with uppercase', () => {
    expect(escapeVersion('v1.0.0-Beta')).toBe('v1.0.0-!beta');
  });

  it('leaves standard versions unchanged', () => {
    expect(escapeVersion('v1.0.0')).toBe('v1.0.0');
  });
});
