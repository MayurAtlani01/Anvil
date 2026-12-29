import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createAuthRefreshCoordinator } from './authRefreshManager.ts';

describe('BUG-007 Single-flight Refresh Token Coordinator', () => {
  it('coalesces 6 concurrent 401 refreshes into exactly 1 refresh HTTP call and rotates tokens once', async () => {
    let storedAccess = 'acc_1';
    let storedRefresh: string | null = 'ref_1';
    let storedCsrf = 'csrf_1';
    let refreshCallCount = 0;
    let releaseRefresh!: () => void;

    const coord = createAuthRefreshCoordinator({
      getRefreshToken: () => storedRefresh,
      onRefreshSuccess: (s) => {
        storedAccess = s.accessToken;
        storedRefresh = s.refreshToken;
        storedCsrf = s.csrfToken;
      },
      onRefreshFailure: () => {
        storedRefresh = null;
      },
      performRefreshRequest: async (tok) => {
        refreshCallCount += 1;
        assert.equal(tok, 'ref_1');
        await new Promise<void>((r) => {
          releaseRefresh = r;
        });
        return {
          ok: true,
          session: {
            accessToken: 'acc_2',
            refreshToken: 'ref_2',
            csrfToken: 'csrf_2',
          },
        };
      },
    });

    const p1 = coord.refreshOnce();
    const p2 = coord.refreshOnce();
    const p3 = coord.refreshOnce();
    const p4 = coord.refreshOnce();
    const p5 = coord.refreshOnce();
    const p6 = coord.refreshOnce();

    assert.equal(refreshCallCount, 1);
    releaseRefresh();
    const results = await Promise.all([p1, p2, p3, p4, p5, p6]);
    assert.deepEqual(results, [true, true, true, true, true, true]);
    assert.equal(refreshCallCount, 1);
    assert.equal(storedAccess, 'acc_2');
    assert.equal(storedRefresh, 'ref_2');
    assert.equal(storedCsrf, 'csrf_2');
  });

  it('clears local auth state on failed refresh and allows a future refresh after login', async () => {
    let storedRefresh: string | null = 'ref_bad';
    let clearedCount = 0;
    let callNum = 0;

    const coord = createAuthRefreshCoordinator({
      getRefreshToken: () => storedRefresh,
      onRefreshSuccess: (s) => {
        storedRefresh = s.refreshToken;
      },
      onRefreshFailure: () => {
        clearedCount += 1;
        storedRefresh = null;
      },
      performRefreshRequest: async () => {
        callNum += 1;
        if (callNum === 1) {
          return { ok: false };
        }
        return {
          ok: true,
          session: { accessToken: 'acc_new', refreshToken: 'ref_new', csrfToken: 'csrf_new' },
        };
      },
    });

    const outcomes = await Promise.all([coord.refreshOnce(), coord.refreshOnce(), coord.refreshOnce()]);
    assert.deepEqual(outcomes, [false, false, false]);
    assert.equal(callNum, 1);
    assert.equal(clearedCount, 1);
    assert.equal(storedRefresh, null);

    // Simulate user logging back in cleanly -> new epoch allows future refresh after previous settled
    storedRefresh = 'ref_fresh';
    coord.bumpEpoch();
    const ok2 = await coord.refreshOnce();
    assert.equal(ok2, true);
    assert.equal(callNum, 2);
    assert.equal(storedRefresh, 'ref_new');
  });

  it('does not restore session if user logs out while refresh is in flight', async () => {
    let storedAccess: string | null = 'acc_old';
    let storedRefresh: string | null = 'ref_old';
    let restoredCalled = false;
    let finishNetwork!: () => void;

    const coord = createAuthRefreshCoordinator({
      getRefreshToken: () => storedRefresh,
      onRefreshSuccess: () => {
        restoredCalled = true;
        storedAccess = 'acc_should_not_exist';
        storedRefresh = 'ref_should_not_exist';
      },
      onRefreshFailure: () => {
        storedAccess = null;
        storedRefresh = null;
      },
      performRefreshRequest: async () => {
        await new Promise<void>((r) => {
          finishNetwork = r;
        });
        return {
          ok: true,
          session: { accessToken: 'acc_rotated', refreshToken: 'ref_rotated', csrfToken: 'c' },
        };
      },
    });

    const epochBefore = coord.getEpoch();
    const inFlight = coord.refreshOnce();

    // Logout occurs mid-flight
    coord.bumpEpoch();
    storedAccess = null;
    storedRefresh = null;

    finishNetwork();
    const ok = await inFlight;
    assert.equal(ok, false);
    assert.notEqual(coord.getEpoch(), epochBefore);
    assert.equal(restoredCalled, false);
    assert.equal(storedAccess, null);
    assert.equal(storedRefresh, null);
  });
});
