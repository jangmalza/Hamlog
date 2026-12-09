import { lazy } from 'react';
import type { ComponentType } from 'react';

export const lazyWithRetry = <Props>(
  importComponent: () => Promise<{ default: ComponentType<Props> }>
) => lazy(async () => {
  try {
    return await importComponent();
  } catch (error: unknown) {
    // Reload if the deployed app refers to an old chunk that no longer exists.
    if (error instanceof Error && (
      error.message.includes('Failed to fetch dynamically imported module')
      || error.message.includes('Importing a module script failed')
    )) {
      window.location.reload();
    }
    throw error;
  }
});
