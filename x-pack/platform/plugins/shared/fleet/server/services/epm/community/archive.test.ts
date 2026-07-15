/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import yazl from 'yazl';
import yauzl from 'yauzl';

import { rewriteGoModuleZip, extractFileFromGoModuleZip } from './archive';

function createTestZip(
  entries: Array<{ name: string; content: string }>
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const zipfile = new yazl.ZipFile();
    for (const entry of entries) {
      zipfile.addBuffer(Buffer.from(entry.content, 'utf8'), entry.name);
    }
    zipfile.end();

    const chunks: Buffer[] = [];
    zipfile.outputStream.on('data', (chunk: Buffer) => chunks.push(chunk));
    zipfile.outputStream.on('end', () => resolve(Buffer.concat(chunks)));
    zipfile.outputStream.on('error', reject);
  });
}

function readZipEntries(buf: Buffer): Promise<Array<{ name: string; content: string }>> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buf, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) return reject(err);
      const results: Array<{ name: string; content: string }> = [];
      zipfile.readEntry();
      zipfile.on('entry', (entry) => {
        zipfile.openReadStream(entry, (streamErr, stream) => {
          if (streamErr || !stream) return reject(streamErr);
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('end', () => {
            results.push({ name: entry.fileName, content: Buffer.concat(chunks).toString('utf8') });
            zipfile.readEntry();
          });
        });
      });
      zipfile.on('end', () => resolve(results));
      zipfile.on('error', reject);
    });
  });
}

describe('rewriteGoModuleZip', () => {
  it('strips module prefix and adds Fleet prefix', async () => {
    const modulePath = 'github.com/efd6/oregon';
    const version = 'v1.0.0';

    const sourceZip = await createTestZip([
      { name: `${modulePath}@${version}/manifest.yml`, content: 'name: oregon' },
      { name: `${modulePath}@${version}/docs/README.md`, content: '# Oregon' },
    ]);

    const result = await rewriteGoModuleZip(sourceZip, modulePath, version, 'oregon');
    const entries = await readZipEntries(result);

    expect(entries).toEqual([
      { name: 'oregon-1.0.0/manifest.yml', content: 'name: oregon' },
      { name: 'oregon-1.0.0/docs/README.md', content: '# Oregon' },
    ]);
  });

  it('skips entries not under the module prefix', async () => {
    const modulePath = 'github.com/efd6/oregon';
    const version = 'v1.0.0';

    const sourceZip = await createTestZip([
      { name: `${modulePath}@${version}/manifest.yml`, content: 'name: oregon' },
      { name: 'unrelated/file.txt', content: 'should be skipped' },
    ]);

    const result = await rewriteGoModuleZip(sourceZip, modulePath, version, 'oregon');
    const entries = await readZipEntries(result);

    expect(entries).toHaveLength(1);
    expect(entries[0]!.name).toBe('oregon-1.0.0/manifest.yml');
  });
});

describe('extractFileFromGoModuleZip', () => {
  it('extracts a specific file by relative path', async () => {
    const modulePath = 'github.com/efd6/oregon';
    const version = 'v1.0.0';

    const sourceZip = await createTestZip([
      { name: `${modulePath}@${version}/manifest.yml`, content: 'name: oregon\nversion: 1.0.0' },
      { name: `${modulePath}@${version}/docs/README.md`, content: '# Oregon' },
    ]);

    const result = await extractFileFromGoModuleZip(sourceZip, modulePath, version, 'manifest.yml');
    expect(result).not.toBeNull();
    expect(result!.toString('utf8')).toBe('name: oregon\nversion: 1.0.0');
  });

  it('returns null for missing files', async () => {
    const modulePath = 'github.com/efd6/oregon';
    const version = 'v1.0.0';

    const sourceZip = await createTestZip([
      { name: `${modulePath}@${version}/manifest.yml`, content: 'name: oregon' },
    ]);

    const result = await extractFileFromGoModuleZip(
      sourceZip,
      modulePath,
      version,
      'nonexistent.yml'
    );
    expect(result).toBeNull();
  });
});
