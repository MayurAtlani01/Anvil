export interface RefreshedSessionTokens {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
}

export interface RefreshHttpOutcome<TSession extends RefreshedSessionTokens = RefreshedSessionTokens> {
  ok: boolean;
  session?: TSession;
}

export interface AuthRefreshCoordinatorOptions<
  TSession extends RefreshedSessionTokens = RefreshedSessionTokens,
> {
  getRefreshToken: () => string | null;
  onRefreshSuccess: (session: TSession) => void;
  onRefreshFailure: () => void;
  performRefreshRequest: (refreshToken: string) => Promise<RefreshHttpOutcome<TSession>>;
}

export function createAuthRefreshCoordinator<
  TSession extends RefreshedSessionTokens = RefreshedSessionTokens,
>(options: AuthRefreshCoordinatorOptions<TSession>) {
  let inFlightRefresh: Promise<boolean> | null = null;
  let authEpoch = 0;

  const getEpoch = () => authEpoch;

  const bumpEpoch = () => {
    authEpoch += 1;
    return authEpoch;
  };

  const refreshOnce = async (): Promise<boolean> => {
    if (inFlightRefresh) {
      return inFlightRefresh;
    }

    const refreshToken = options.getRefreshToken();
    if (!refreshToken) {
      return false;
    }

    const epochAtStart = authEpoch;
    const run = (async (): Promise<boolean> => {
      try {
        const result = await options.performRefreshRequest(refreshToken);
        // Never restore a session if logout/login switched auth epoch while refresh was in flight
        if (authEpoch !== epochAtStart) {
          return false;
        }
        if (!result.ok || !result.session) {
          options.onRefreshFailure();
          return false;
        }
        options.onRefreshSuccess(result.session);
        return true;
      } catch {
        if (authEpoch === epochAtStart) {
          options.onRefreshFailure();
        }
        return false;
      } finally {
        inFlightRefresh = null;
      }
    })();

    inFlightRefresh = run;
    return run;
  };

  return {
    refreshOnce,
    bumpEpoch,
    getEpoch,
  };
}
