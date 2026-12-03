"use client";

/**
 * components/LoginScreen.tsx
 *
 * AP-branded login form. Matches the existing globals.css design language
 * (IBM Plex Sans, Barlow Condensed, AP red #d0021b, AP black #111111).
 */

import { useEffect, useRef, useState } from "react";
import { useAuth } from "./AuthContext";

export default function LoginScreen() {
  const { loading, error, loginEAP, clearError } = useAuth();
  const [loginName, setLoginName] = useState("");
  const [password,  setPassword]  = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginName.trim() || !password.trim()) return;
    await loginEAP({ loginName: loginName.trim(), password });
  };

  const canSubmit = loginName.trim() && password.trim() && !loading;

  return (
    <div className="ap-app" style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>

      <header className="ap-header">
        <div className="ap-header-inner">
          <img src="/aplogo.jpg" alt="AP" className="ap-logo" />
          <div className="ap-header-divider" />
          <span className="ap-header-title">Commerce AI Agent</span>
        </div>
      </header>

      <div style={{
        flex: 1,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "var(--ap-gray-100)",
        padding: 24,
      }}>
        <div style={{
          width: "100%",
          maxWidth: 400,
          background: "#fff",
          border: "1px solid var(--ap-border)",
          borderRadius: 2,
          boxShadow: "0 2px 12px rgba(0,0,0,0.08)",
          overflow: "hidden",
        }}>

          {/* Card header */}
          <div style={{
            borderTop: "3px solid var(--ap-red)",
            padding: "24px 28px 20px",
            borderBottom: "1px solid var(--ap-border)",
          }}>
            <div style={{
              fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif",
              fontSize: 22,
              fontWeight: 800,
              letterSpacing: "0.04em",
              textTransform: "uppercase" as const,
              color: "var(--ap-black)",
              marginBottom: 2,
            }}>
              Sign In
            </div>
            <div style={{ fontSize: 12, color: "var(--ap-gray-500)" }}>
                AP Commerce AI Agent
            </div>
          </div>

          {/* Form */}
          <div style={{ padding: "24px 28px 28px" }}>

            {/* Error banner */}
            {error && (
              <div style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                background: "#fef2f2",
                border: "1px solid #fca5a5",
                borderRadius: 2,
                padding: "10px 12px",
                marginBottom: 18,
                fontSize: 12,
                color: "#b91c1c",
                lineHeight: 1.5,
              }}>
                <span style={{ flexShrink: 0, marginTop: 1 }}>⚠</span>
                <span style={{ flex: 1 }}>{error}</span>
                <button
                  type="button"
                  onClick={clearError}
                  style={{
                    background: "none", border: "none", color: "#b91c1c",
                    fontSize: 16, cursor: "pointer", padding: 0, lineHeight: 1, flexShrink: 0,
                  }}
                  aria-label="Dismiss"
                >×</button>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate>

              <div style={{ marginBottom: 14 }}>
                <label htmlFor="loginName" style={{
                  display: "block", fontSize: 10, fontWeight: 600,
                  letterSpacing: "0.08em", textTransform: "uppercase" as const,
                  color: "var(--ap-gray-500)", marginBottom: 6,
                }}>
                  Username
                </label>
                <input
                  ref={inputRef}
                  id="loginName"
                  type="text"
                  value={loginName}
                  onChange={e => { setLoginName(e.target.value); if (error) clearError(); }}
                  placeholder="Enter your login ID"
                  autoComplete="username"
                  disabled={loading}
                  spellCheck={false}
                  style={{
                    width: "100%", boxSizing: "border-box" as const,
                    padding: "9px 12px",
                    border: `1px solid ${error ? "#fca5a5" : "var(--ap-gray-300)"}`,
                    borderRadius: 2, fontSize: 13,
                    fontFamily: "'IBM Plex Sans', sans-serif",
                    color: "var(--ap-black)", outline: "none",
                    background: loading ? "var(--ap-gray-100)" : "#fff",
                  }}
                />
              </div>

              <div style={{ marginBottom: 22 }}>
                <label htmlFor="password" style={{
                  display: "block", fontSize: 10, fontWeight: 600,
                  letterSpacing: "0.08em", textTransform: "uppercase" as const,
                  color: "var(--ap-gray-500)", marginBottom: 6,
                }}>
                  Password
                </label>
                <div style={{ position: "relative" }}>
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={e => { setPassword(e.target.value); if (error) clearError(); }}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    disabled={loading}
                    style={{
                      width: "100%", boxSizing: "border-box" as const,
                      padding: "9px 36px 9px 12px",
                      border: `1px solid ${error ? "#fca5a5" : "var(--ap-gray-300)"}`,
                      borderRadius: 2, fontSize: 13,
                      fontFamily: "'IBM Plex Sans', sans-serif",
                      color: "var(--ap-black)", outline: "none",
                      background: loading ? "var(--ap-gray-100)" : "#fff",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(p => !p)}
                    tabIndex={-1}
                    style={{
                      position: "absolute", right: 8, top: "50%",
                      transform: "translateY(-50%)",
                      background: "none", border: "none", cursor: "pointer",
                      color: "var(--ap-gray-500)", padding: 2,
                      fontSize: 15, lineHeight: 1, display: "flex",
                      alignItems: "center", justifyContent: "center",
                    }}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={!canSubmit}
                className="ap-btn ap-btn-red"
                style={{
                  width: "100%", height: 40, fontSize: 13,
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                }}
              >
                {loading && (
                  <span style={{
                    width: 13, height: 13,
                    border: "2px solid rgba(255,255,255,0.4)",
                    borderTopColor: "#fff", borderRadius: "50%",
                    display: "inline-block",
                    animation: "spin 0.7s linear infinite",
                  }} />
                )}
                {loading ? "Signing in…" : "Sign In"}
              </button>
            </form>
          </div>

          {/* Footer */}
          <div style={{
            padding: "12px 28px",
            borderTop: "1px solid var(--ap-border)",
            display: "flex",
            justifyContent: "space-between",
            fontSize: 10,
            color: "var(--ap-gray-500)",
          }}>
            <span>© {new Date().getFullYear()} The Associated Press</span>
            <span>{process.env.NEXT_PUBLIC_APP_VERSION ?? ""}</span>
          </div>
        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
