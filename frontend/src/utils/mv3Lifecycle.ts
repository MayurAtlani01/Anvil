export function resolveSidePanelOpenState(
  volatileOpen: boolean,
  sessionOpen?: boolean | null,
): boolean {
  if (typeof sessionOpen === 'boolean') {
    return volatileOpen || sessionOpen;
  }
  return Boolean(volatileOpen);
}

export function computeReconnectDelayMs(attempt: number): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  return Math.min(5000, 250 * Math.pow(2, safeAttempt));
}

export interface MountHandle {
  unmount: () => void;
  cleanupListeners?: () => void;
}

export function createContentMountController() {
  let activeHandle: MountHandle | null = null;

  return {
    mount(nextHandle: MountHandle) {
      if (activeHandle) {
        try {
          activeHandle.cleanupListeners?.();
        } catch {
          // Ignore teardown errors when replacing stale mount
        }
        try {
          activeHandle.unmount();
        } catch {
          // Ignore unmount errors
        }
      }
      activeHandle = nextHandle;
    },
    unmountAll() {
      if (!activeHandle) return;
      try {
        activeHandle.cleanupListeners?.();
      } finally {
        try {
          activeHandle.unmount();
        } finally {
          activeHandle = null;
        }
      }
    },
    isMounted(): boolean {
      return activeHandle !== null;
    },
  };
}
