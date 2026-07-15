/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

/**
 * Escapes a Go module path for use in GOPROXY URLs.
 * Uppercase ASCII letters are replaced with '!' followed by the lowercase letter.
 * See https://go.dev/ref/mod#goproxy-protocol
 */
export function escapeModulePath(modulePath: string): string {
  let escaped = '';
  for (const ch of modulePath) {
    if (ch >= 'A' && ch <= 'Z') {
      escaped += '!' + ch.toLowerCase();
    } else {
      escaped += ch;
    }
  }
  return escaped;
}

/**
 * Escapes a version string for use in GOPROXY URLs.
 * Same encoding as module paths: uppercase → '!' + lowercase.
 */
export function escapeVersion(version: string): string {
  return escapeModulePath(version);
}
