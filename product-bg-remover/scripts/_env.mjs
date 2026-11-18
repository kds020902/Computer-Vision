// Shared helpers for Node scripts: OS-independent paths (Windows drive letters, spaces, Korean names),
// the Python executable, and Playwright from the project's devDependencies.
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

/** Absolute filesystem path of the project root (product-bg-remover/). */
export const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Python interpreter: $PYTHON, else "python" on Windows and "python3" elsewhere. */
export const PYTHON = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

/** Playwright from node_modules (pinned devDependency). Browsers: `npx playwright install chromium`. */
export function loadPlaywright() {
  const require = createRequire(import.meta.url);
  try {
    return require('playwright');
  } catch {
    throw new Error('Playwright가 없습니다. `npm ci` 후 `npx playwright install chromium`을 실행하세요.');
  }
}
