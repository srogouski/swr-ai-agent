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
        background: "#f4f4f4",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}>
        <div style={{
          width: 32, height: 32,
          border: "3px solid #e0e0e0",
          borderTopColor: "#d0021b",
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
      <div style={{ textAlign: "right" }}>
        <div style={{
          fontFamily: "'IBM Plex Sans', sans-serif",
          fontSize: 13, fontWeight: 600, color: "#fff", lineHeight: 1.2,
        }}>
          {user.firstName} {user.lastName}
        </div>
        <div style={{ fontSize: 10, color: "#ccc", letterSpacing: "0.03em" }}>
          {user.organizationName}
        </div>
      </div>
      <button
        type="button"
        onClick={logout}
        className="ap-btn ap-btn-red"
        style={{ fontWeight: 600, fontSize: 14, letterSpacing: "0.04em", boxShadow: "0 2px 8px rgba(229,57,53,0.10)" }}
      >
        Sign Out
      </button>
    </div>
  );
}
