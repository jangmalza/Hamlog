import { lazy } from 'react';
import type { ComponentType } from 'react';

const RELOAD_MARKER_PREFIX = 'hamlog_bundle_reload_';
const RELOAD_GRACE_MS = 10_000;

// Chromium, Safari and Firefox each word a failed dynamic import differently, and
// Vite reports a bundle's missing stylesheet on its own.
const BUNDLE_LOAD_ERROR_MESSAGES = [
  'Failed to fetch dynamically imported module',
  'Importing a module script failed',
  'error loading dynamically imported module',
  'Unable to preload CSS'
];

export const isBundleLoadError = (error: unknown) => error instanceof Error
  && BUNDLE_LOAD_ERROR_MESSAGES.some(message => error.message.includes(message));

/**
 * Records that this tab reloads for the bundle and returns true, or returns false
 * if it already did. The record outlives the reload, which is what stops a loop.
 */
const claimReload = (name: string) => {
  try {
    const key = `${RELOAD_MARKER_PREFIX}${name}`;
    if (window.sessionStorage.getItem(key)) return false;
    window.sessionStorage.setItem(key, '1');
    return true;
  } catch {
    // An attempt that cannot be remembered could repeat forever, so it is not made.
    return false;
  }
};

const forgetReload = (name: string) => {
  try {
    window.sessionStorage.removeItem(`${RELOAD_MARKER_PREFIX}${name}`);
  } catch {
    // Nothing was recorded without storage.
  }
};

/**
 * A lazy component whose bundle may have been replaced by a deploy while the tab
 * was open. The first failure reloads the page once to pick up the new build; if
 * the bundle still cannot be loaded the error is thrown to the nearest error
 * boundary instead of reloading again.
 *
 * `name` must be unique per bundle: another bundle loading successfully after the
 * reload must not make this one eligible for a second reload.
 */
export const lazyWithRetry = <Props>(
  name: string,
  importComponent: () => Promise<{ default: ComponentType<Props> }>
) => lazy(async () => {
  try {
    const loaded = await importComponent();
    forgetReload(name);
    return loaded;
  } catch (error: unknown) {
    if (isBundleLoadError(error) && claimReload(name)) {
      window.location.reload();
      // Keep the current fallback on screen while the browser leaves the page. If it
      // never does (a leave prompt was declined, say), report the failure after all.
      await new Promise(resolve => window.setTimeout(resolve, RELOAD_GRACE_MS));
    }
    throw error;
  }
});
