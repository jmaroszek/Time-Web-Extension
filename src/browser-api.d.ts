// The few extension APIs this package calls, declared by hand instead of
// pulling in @types/chrome. `scripts/verify-package.mjs` holds the built files
// to this same list, so a new call has to be added in both places.
declare namespace chrome {
  namespace runtime {
    const id: string;
    const lastError: { message?: string } | null | undefined;
    const onMessage: import("./status").MessageEvent;
  }
  namespace tabs {
    type Tab = { id?: number };
    function query(
      queryInfo: { active: true; currentWindow: true },
      callback: (tabs: Tab[]) => void
    ): void;
    function sendMessage(
      tabId: number,
      message: unknown,
      callback: (response: unknown) => void
    ): void;
  }
}
