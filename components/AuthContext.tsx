"use client";

/**
 * components/AuthContext.tsx
 *
 * React context for eAP auth state.
 * On mount calls /api/auth/me to restore an existing session.
 * Exposes loginEAP(), logout(), user, loading, error, and systemContext.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useReducer,
} from "react";
import type { SessionUser } from "../src/lib/auth-session";

type AuthState = {
  user:    SessionUser | null;
  loading: boolean;
  error:   string | null;
};

type AuthAction =
  | { type: "SESSION_RESTORED"; payload: SessionUser }
  | { type: "NO_SESSION" }
  | { type: "LOGIN_SUCCESS"; payload: SessionUser }
  | { type: "LOGIN_ERROR"; payload: string }
  | { type: "LOGOUT" }
  | { type: "SET_LOADING"; payload: boolean }
  | { type: "CLEAR_ERROR" };

const initialState: AuthState = { user: null, loading: true, error: null };

function authReducer(state: AuthState, action: AuthAction): AuthState {
  switch (action.type) {
    case "SESSION_RESTORED": return { user: action.payload, loading: false, error: null };
    case "NO_SESSION":       return { user: null, loading: false, error: null };
    case "LOGIN_SUCCESS":    return { user: action.payload, loading: false, error: null };
    case "LOGIN_ERROR":      return { ...state, loading: false, error: action.payload };
    case "LOGOUT":           return { user: null, loading: false, error: null };
    case "SET_LOADING":      return { ...state, loading: action.payload };
    case "CLEAR_ERROR":      return { ...state, error: null };
    default:                 return state;
  }
}

type AuthContextValue = AuthState & {
  loginEAP:      (args: { loginName: string; password: string }) => Promise<void>;
  logout:        () => Promise<void>;
  clearError:    () => void;
  systemContext: string | null;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(authReducer, initialState);

  // Restore session on mount
  useEffect(() => {
    fetch("/api/auth/me", { credentials: "include" })
      .then(res => res.ok ? res.json() : Promise.reject())
      .then(data => dispatch({ type: "SESSION_RESTORED", payload: (data as { user: SessionUser }).user }))
      .catch(() => dispatch({ type: "NO_SESSION" }));
  }, []);

  const loginEAP = useCallback(async ({ loginName, password }: { loginName: string; password: string }) => {
    dispatch({ type: "SET_LOADING", payload: true });
    dispatch({ type: "CLEAR_ERROR" });
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ loginName, password }),
      });
      const data = await res.json() as { user?: SessionUser; error?: string };
      if (!res.ok) {
        dispatch({ type: "LOGIN_ERROR", payload: data.error ?? "Login failed." });
      } else {
        dispatch({ type: "LOGIN_SUCCESS", payload: data.user! });
      }
    } catch {
      dispatch({ type: "LOGIN_ERROR", payload: "Unable to connect. Please try again." });
    }
  }, []);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    dispatch({ type: "LOGOUT" });
  }, []);

  const clearError = useCallback(() => dispatch({ type: "CLEAR_ERROR" }), []);

  const systemContext = state.user
    ? `You are an AP Commerce AI Agent assisting ${state.user.firstName} ${state.user.lastName} (${state.user.loginName}).
Their organization is "${state.user.organizationName}" (Organization ID: ${state.user.organizationId}).
When searching for users or data, default to scoping results to Organization ID ${state.user.organizationId} unless the user explicitly requests a broader search.
Always address the user by their first name (${state.user.firstName}).`
    : null;

  return (
    <AuthContext.Provider value={{ ...state, loginEAP, logout, clearError, systemContext }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
