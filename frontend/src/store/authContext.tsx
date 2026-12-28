import React, { createContext, useContext, useState, useEffect } from "react";
import { type User, API_BASE } from "../api/client";

export interface LoginResult {
  mfaRequired?: boolean;
  challengeId?: string;
  devOtpHint?: string;
  user?: User;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (email: string, password: string, rememberMe?: boolean) => Promise<LoginResult>;
  verifyMfa: (challengeId: string, code: string) => Promise<User>;
  logout: () => void;
  updateCurrentUser: (nextUser: User) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function readStoredToken(): string | null {
  return localStorage.getItem("mediscribe_token") || sessionStorage.getItem("mediscribe_token");
}

function readStoredUser(): User | null {
  const savedUser =
    localStorage.getItem("mediscribe_user") || sessionStorage.getItem("mediscribe_user");
  if (!savedUser) return null;
  try {
    return JSON.parse(savedUser);
  } catch {
    return null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(readStoredToken);
  const [user, setUser] = useState<User | null>(readStoredUser);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(readStoredToken()));

  // Always verify cached user & role against trusted server-side /auth/me record
  useEffect(() => {
    const currentToken = readStoredToken();
    if (!currentToken) {
      queueMicrotask(() => setIsLoading(false));
      return;
    }
    let active = true;
    fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${currentToken}` },
    })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setToken(null);
          setUser(null);
          localStorage.removeItem("mediscribe_token");
          localStorage.removeItem("mediscribe_user");
          sessionStorage.removeItem("mediscribe_token");
          sessionStorage.removeItem("mediscribe_user");
          return;
        }
        const serverUser: User = await res.json();
        setUser(serverUser);
        localStorage.setItem("mediscribe_user", JSON.stringify(serverUser));
      })
      .catch(() => {
        // Keep session offline if backend is temporarily unreachable; API calls still enforce auth
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Clean session expiration handler (avoids abrupt window.location.reload())
  useEffect(() => {
    const handleSessionExpired = () => {
      setToken(null);
      setUser(null);
      localStorage.removeItem("mediscribe_token");
      localStorage.removeItem("mediscribe_user");
      sessionStorage.removeItem("mediscribe_token");
      sessionStorage.removeItem("mediscribe_user");
    };
    window.addEventListener("mediscribe:auth:session_expired", handleSessionExpired);
    return () => {
      window.removeEventListener("mediscribe:auth:session_expired", handleSessionExpired);
    };
  }, []);

  const persistSession = (accessToken: string, userData: User, rememberMe = true) => {
    setToken(accessToken);
    setUser(userData);
    // Clear opposite store, always write mediscribe_token to localStorage when remembered (keeps API client compatible)
    localStorage.setItem("mediscribe_token", accessToken);
    localStorage.setItem("mediscribe_user", JSON.stringify(userData));
    if (!rememberMe) {
      sessionStorage.setItem("mediscribe_remember", "false");
    } else {
      sessionStorage.setItem("mediscribe_remember", "true");
    }
  };

  const login = async (email: string, password: string, rememberMe = true): Promise<LoginResult> => {
    const response = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, remember_me: rememberMe }),
    });
    const res = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err: any = new Error(res.detail || "Authentication failed.");
      err.detail = res.detail || "Authentication failed.";
      throw err;
    }

    if (res.mfa_required) {
      return {
        mfaRequired: true,
        challengeId: res.mfa_challenge_id,
        devOtpHint: res.dev_otp_hint,
        user: res.user,
      };
    }

    persistSession(res.access_token, res.user, rememberMe);
    return { mfaRequired: false, user: res.user };
  };

  const verifyMfa = async (challengeId: string, code: string): Promise<User> => {
    const response = await fetch(`${API_BASE}/auth/mfa/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challenge_id: challengeId, code }),
    });
    const res = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err: any = new Error(res.detail || "Invalid verification code.");
      err.detail = res.detail || "Invalid verification code.";
      throw err;
    }
    const rememberMe = sessionStorage.getItem("mediscribe_remember") !== "false";
    persistSession(res.access_token, res.user, rememberMe);
    return res.user;
  };

  const updateCurrentUser = (nextUser: User) => {
    setUser(nextUser);
    localStorage.setItem("mediscribe_user", JSON.stringify(nextUser));
  };

  const logout = () => {
    const activeToken = readStoredToken();
    if (activeToken) {
      fetch(`${API_BASE}/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${activeToken}` },
      }).catch(() => {});
    }
    setToken(null);
    setUser(null);
    localStorage.removeItem("mediscribe_token");
    localStorage.removeItem("mediscribe_user");
    sessionStorage.removeItem("mediscribe_token");
    sessionStorage.removeItem("mediscribe_user");
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, verifyMfa, logout, updateCurrentUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
