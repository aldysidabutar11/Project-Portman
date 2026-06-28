import type { SupportedPlatform } from '../types.js';

export function getPlatform(): SupportedPlatform {
  const platform = process.platform;
  if (platform === 'darwin' || platform === 'linux' || platform === 'win32') {
    return platform;
  }
  // Treat unknown unix-likes as linux for command selection purposes.
  return 'linux';
}

export function isWindows(): boolean {
  return getPlatform() === 'win32';
}
