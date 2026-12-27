import { and, eq } from 'drizzle-orm';
import yauzl from 'yauzl';
import { db } from '../../db/client.js';
import { releases } from '../../db/schema.js';
import { config } from '../../config.js';
import { badRequest } from '../../common/errors.js';

export const semver = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;
export const compareVersions = (a: string, b: string) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

const meta = {
  version: releases.version, channel: releases.channel, notes: releases.notes, minChromeVersion: releases.minChromeVersion,
  webStoreUrl: releases.webStoreUrl, sha256: releases.sha256, size: releases.size, publishedAt: releases.publishedAt,
};
export const publishedReleases = async (channel = 'stable') =>
  (await db.select(meta).from(releases).where(and(eq(releases.published, true), eq(releases.channel, channel))))
    .sort((a, b) => compareVersions(b.version, a.version));
export const latestRelease = async (channel = 'stable') => (await publishedReleases(channel))[0] ?? null;

export const describeRelease = (r: NonNullable<Awaited<ReturnType<typeof latestRelease>>>) => ({
  ...r,
  installMethod: r.webStoreUrl ? 'chrome_web_store' as const : 'manual_unpacked' as const,
  downloadUrl: r.sha256 ? `${config.API_URL}/api/v1/extension/releases/${r.version}/download` : null,
});

/** Reads manifest.json from the archive without extracting anything to disk. */
export function readManifest(zip: Buffer): Promise<{ manifest_version?: number; version?: string }> {
  return new Promise((resolve, reject) => {
    const fail = (m: string) => reject(badRequest(m));
    yauzl.fromBuffer(zip, { lazyEntries: true }, (err, file) => {
      if (err || !file) return fail('Not a valid zip file');
      file.on('error', () => fail('Not a valid zip file'));
      file.on('end', () => fail('manifest.json must be at the root of the zip'));
      file.on('entry', (entry) => {
        if (entry.fileName !== 'manifest.json') return file.readEntry();
        if (entry.uncompressedSize > 256 * 1024) return fail('manifest.json is too large');
        file.openReadStream(entry, (e, stream) => {
          if (e || !stream) return fail('Cannot read manifest.json');
          const parts: Buffer[] = [];
          stream.on('data', (d) => parts.push(d));
          stream.on('error', () => fail('Cannot read manifest.json'));
          stream.on('end', () => {
            try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { fail('manifest.json is not valid JSON'); }
          });
        });
      });
      file.readEntry();
    });
  });
}
