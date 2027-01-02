import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

interface VersionState {
  version: string;
  hash: string;
  updatedAt: string;
}

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  const entries = fs.readdirSync(dir, {withFileTypes: true});
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(fullPath, acc);
    } else if (entry.isFile()) {
      acc.push(fullPath);
    }
  }
  return acc;
}

function computeSourceHash(rootDir: string): string {
  const hash = crypto.createHash('sha256');
  const files: string[] = [
    ...collectSourceFiles(path.join(rootDir, 'src')),
    ...collectSourceFiles(path.join(rootDir, 'shared')),
  ];
  for (const singleFile of ['server.ts', 'index.html']) {
    const full = path.join(rootDir, singleFile);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      files.push(full);
    }
  }
  files.sort();
  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    hash.update(rel);
    hash.update('\0');
    hash.update(fs.readFileSync(filePath));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

function bumpPatchVersion(version: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec((version || '').trim());
  if (!match) return '1.0.1';
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]) + 1;
  return `${major}.${minor}.${patch}`;
}

function resolveAppVersion(rootDir: string): {version: string; updatedAt: string} {
  const pkgJsonPath = path.resolve(rootDir, 'package.json');
  const versionFilePath = path.resolve(rootDir, 'version.json');
  let pkgVersion = '1.0.0';
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8')) as {version?: string};
    if (pkg.version) pkgVersion = pkg.version;
  } catch {
    // Fallback to default version
  }

  let stored: VersionState | null = null;
  try {
    if (fs.existsSync(versionFilePath)) {
      stored = JSON.parse(fs.readFileSync(versionFilePath, 'utf-8')) as VersionState;
    }
  } catch {
    stored = null;
  }

  const currentHash = computeSourceHash(rootDir);
  if (stored && stored.version && stored.hash === currentHash) {
    return {
      version: stored.version,
      updatedAt: stored.updatedAt || '',
    };
  }

  const baseVersion = stored?.version || pkgVersion;
  const nextVersion = stored ? bumpPatchVersion(baseVersion) : baseVersion;
  const nextState: VersionState = {
    version: nextVersion,
    hash: currentHash,
    updatedAt: new Date().toISOString(),
  };

  try {
    fs.writeFileSync(versionFilePath, JSON.stringify(nextState, null, 2) + '\n', 'utf-8');
  } catch {
    // Ignore write failures in read-only environments
  }

  return {
    version: nextState.version,
    updatedAt: nextState.updatedAt,
  };
}

export default defineConfig(() => {
  const {version: appVersion, updatedAt: appUpdatedAt} = resolveAppVersion(import.meta.dirname);

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_UPDATED_AT__: JSON.stringify(appUpdatedAt),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
