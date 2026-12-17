/**
 * Browser storage that may be missing, full or blocked (private mode, a sandboxed frame): the
 * one guarded way in, so nothing that keeps a project here can break the app.
 */
export type Store = Pick<Storage, "getItem" | "setItem">;

/** localStorage, or null where the browser has none or refuses it. */
export const localStore = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** sessionStorage (this tab's own), or null where the browser has none or refuses it. */
export const sessionStore = (): Store | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
};
