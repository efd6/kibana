/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import yauzl from 'yauzl';

/**
 * Re-packs a Go module proxy zip (entries under `{modulePath}@{version}/`)
 * into the format Fleet expects (entries under `{packageName}-{version}/`).
 *
 * The Go module proxy nests all entries under the module path + version prefix.
 * Fleet's archive unpacker expects entries under `{name}-{version}/`.
 * This function strips the Go prefix and replaces it with Fleet's convention.
 */
export async function rewriteGoModuleZip(
  zipBuffer: Buffer,
  modulePath: string,
  version: string,
  packageName: string
): Promise<Buffer> {
  const goPrefix = `${modulePath}@${version}/`;
  const fleetPrefix = `${packageName}-${version.replace(/^v/, '')}/`;

  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(zipBuffer, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) {
        return reject(err || new Error('Failed to open zip'));
      }

      const entries: Array<{ name: string; data: Buffer }> = [];
      zipfile.readEntry();

      zipfile.on('entry', (entry) => {
        if (!entry.fileName.startsWith(goPrefix)) {
          zipfile.readEntry();
          return;
        }

        const relativePath = entry.fileName.slice(goPrefix.length);
        if (relativePath === '' || entry.fileName.endsWith('/')) {
          zipfile.readEntry();
          return;
        }

        zipfile.openReadStream(entry, (streamErr, readStream) => {
          if (streamErr || !readStream) {
            return reject(streamErr || new Error('Failed to read entry'));
          }

          const chunks: Buffer[] = [];
          readStream.on('data', (chunk: Buffer) => chunks.push(chunk));
          readStream.on('end', () => {
            entries.push({ name: fleetPrefix + relativePath, data: Buffer.concat(chunks) });
            zipfile.readEntry();
          });
          readStream.on('error', reject);
        });
      });

      zipfile.on('end', () => {
        resolve(buildZipBuffer(entries));
      });

      zipfile.on('error', reject);
    });
  });
}

/**
 * Extracts a single file from a Go module zip by relative path.
 * Returns null if the file is not found.
 */
export async function extractFileFromGoModuleZip(
  zipBuffer: Buffer,
  modulePath: string,
  version: string,
  relativePath: string
): Promise<Buffer | null> {
  const targetEntry = `${modulePath}@${version}/${relativePath}`;

  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(zipBuffer, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) {
        return reject(err || new Error('Failed to open zip'));
      }

      zipfile.readEntry();

      zipfile.on('entry', (entry) => {
        if (entry.fileName === targetEntry) {
          zipfile.openReadStream(entry, (streamErr, readStream) => {
            if (streamErr || !readStream) {
              return reject(streamErr || new Error('Failed to read entry'));
            }
            const chunks: Buffer[] = [];
            readStream.on('data', (chunk: Buffer) => chunks.push(chunk));
            readStream.on('end', () => resolve(Buffer.concat(chunks)));
            readStream.on('error', reject);
          });
        } else {
          zipfile.readEntry();
        }
      });

      zipfile.on('end', () => resolve(null));
      zipfile.on('error', reject);
    });
  });
}

function buildZipBuffer(entries: Array<{ name: string; data: Buffer }>): Buffer {
  // Minimal zip construction — uses store (no compression) for simplicity.
  // Production would use a proper zip library; for PoC this is sufficient.
  const localHeaders: Buffer[] = [];
  const centralHeaders: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuffer = Buffer.from(entry.name, 'utf8');
    const localHeader = Buffer.alloc(30 + nameBuffer.length);
    localHeader.writeUInt32LE(0x04034b50, 0); // local file header signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // flags
    localHeader.writeUInt16LE(0, 8); // compression: store
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0, 12); // mod date
    localHeader.writeUInt32LE(crc32(entry.data), 14); // crc-32
    localHeader.writeUInt32LE(entry.data.length, 18); // compressed size
    localHeader.writeUInt32LE(entry.data.length, 22); // uncompressed size
    localHeader.writeUInt16LE(nameBuffer.length, 26); // filename length
    localHeader.writeUInt16LE(0, 28); // extra field length
    nameBuffer.copy(localHeader, 30);
    localHeaders.push(localHeader, entry.data);

    const centralDir = Buffer.alloc(46 + nameBuffer.length);
    centralDir.writeUInt32LE(0x02014b50, 0); // central directory signature
    centralDir.writeUInt16LE(20, 4); // version made by
    centralDir.writeUInt16LE(20, 6); // version needed
    centralDir.writeUInt16LE(0, 8); // flags
    centralDir.writeUInt16LE(0, 10); // compression: store
    centralDir.writeUInt16LE(0, 12); // mod time
    centralDir.writeUInt16LE(0, 14); // mod date
    centralDir.writeUInt32LE(crc32(entry.data), 16); // crc-32
    centralDir.writeUInt32LE(entry.data.length, 20); // compressed size
    centralDir.writeUInt32LE(entry.data.length, 24); // uncompressed size
    centralDir.writeUInt16LE(nameBuffer.length, 28); // filename length
    centralDir.writeUInt16LE(0, 30); // extra field length
    centralDir.writeUInt16LE(0, 32); // file comment length
    centralDir.writeUInt16LE(0, 34); // disk number start
    centralDir.writeUInt16LE(0, 36); // internal file attributes
    centralDir.writeUInt32LE(0, 38); // external file attributes
    centralDir.writeUInt32LE(offset, 42); // relative offset of local header
    nameBuffer.copy(centralDir, 46);
    centralHeaders.push(centralDir);

    offset += localHeader.length + entry.data.length;
  }

  const centralDirBuffer = Buffer.concat(centralHeaders);
  const endOfCentral = Buffer.alloc(22);
  endOfCentral.writeUInt32LE(0x06054b50, 0); // end of central directory signature
  endOfCentral.writeUInt16LE(0, 4); // disk number
  endOfCentral.writeUInt16LE(0, 6); // central dir disk
  endOfCentral.writeUInt16LE(entries.length, 8); // entries on this disk
  endOfCentral.writeUInt16LE(entries.length, 10); // total entries
  endOfCentral.writeUInt32LE(centralDirBuffer.length, 12); // central dir size
  endOfCentral.writeUInt32LE(offset, 16); // central dir offset
  endOfCentral.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localHeaders, centralDirBuffer, endOfCentral]);
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
