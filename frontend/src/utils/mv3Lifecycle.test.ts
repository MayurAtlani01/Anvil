import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  computeReconnectDelayMs,
  createContentMountController,
  resolveSidePanelOpenState,
} from './mv3Lifecycle.ts';

test('BUG-012 resolves side panel state from session fallback when volatile SW state resets', () => {
  assert.equal(resolveSidePanelOpenState(false, true), true);
  assert.equal(resolveSidePanelOpenState(true, false), true);
  assert.equal(resolveSidePanelOpenState(false, false), false);
});

test('BUG-012 computes bounded exponential reconnect backoff for sidepanel port', () => {
  assert.equal(computeReconnectDelayMs(0), 250);
  assert.equal(computeReconnectDelayMs(1), 500);
  assert.equal(computeReconnectDelayMs(5), 5000);
});

test('BUG-012 unmounts prior React root and tears down listeners without duplicate mounts', () => {
  let unmountCount = 0;
  let storageCleaned = 0;
  let runtimeCleaned = 0;
  const ctrl = createContentMountController();

  ctrl.mount({
    unmount: () => {
      unmountCount += 1;
    },
    cleanupListeners: () => {
      storageCleaned += 1;
      runtimeCleaned += 1;
    },
  });
  ctrl.mount({
    unmount: () => {},
    cleanupListeners: () => {},
  });
  assert.equal(unmountCount, 1);
  assert.equal(storageCleaned, 1);
  assert.equal(runtimeCleaned, 1);

  ctrl.unmountAll();
  assert.equal(ctrl.isMounted(), false);
});
