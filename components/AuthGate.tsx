"use client";

/**
 * components/AuthGate.tsx
 *
 * Blocks the chat UI until the user is authenticated.
 * Shows a loading spinner while checking session,
 * LoginScreen if unauthenticated, chat if authenticated.
 */

import { useAuth } from "./AuthContext";
import LoginScreen from "./LoginScreen";

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div style={{
        minHeight: "100vh",
        background: "var(--bg)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}>
        <div style={{
          width: 32, height: 32,
          border: "3px solid var(--line)",
          borderTopColor: "var(--accent)",
          borderRadius: "50%",
          animation: "spin 0.7s linear infinite",
        }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (!user) return <LoginScreen />;

  return <>{children}</>;
}

/**
 * UserBadge — add to the existing ap-header-inner div in page.tsx.
 * Shows "FirstName LastName / OrgName  [Sign Out]" in the header.
 */
export function UserBadge() {
  const { user, logout } = useAuth();
  if (!user) return null;

  return (
    <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 14 }}>
      <div style={{ textAlign: "right", height: 34, display: "flex", flexDirection: "column", justifyContent: "center", overflow: "hidden", minWidth: 0 }}>
        <div style={{
          fontFamily: "'Inter', sans-serif",
          fontSize: 13, fontWeight: 600, color: "var(--text)", lineHeight: 1.15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
        }}>
          {user.firstName} {user.lastName}
        </div>
        <div style={{ fontSize: 10, color: "var(--muted)", fontFamily: "var(--mono)", lineHeight: 1.1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {user.organizationName}
        </div>
      </div>
      <button
        type="button"
        onClick={logout}
        className="ap-btn ap-btn-red"
        style={{ fontWeight: 600, fontSize: 13, height: 34 }}
      >
        Sign Out
      </button>
    </div>
  );
}
