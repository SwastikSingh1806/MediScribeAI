import React, { createContext, useContext, useState, useEffect } from "react";
import { type User, api } from "../api/client";

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(() => {
    return localStorage.getItem("mediscribe_token");
  });

  const [user, setUser] = useState<User | null>(() => {
    const savedUser = localStorage.getItem("mediscribe_user");
    if (savedUser) {
      try {
        return JSON.parse(savedUser);
      } catch {
        return null;
      }
    }
    return null;
  });

  const [isLoading] = useState(false);

  // Clean session expiration handler (avoids abrupt window.location.reload())
  useEffect(() => {
    const handleSessionExpired = () => {
      setToken(null);
      setUser(null);
    };
    window.addEventListener("mediscribe:auth:session_expired", handleSessionExpired);
    return () => {
      window.removeEventListener("mediscribe:auth:session_expired", handleSessionExpired);
    };
  }, []);

  const login = async (email: string, password: string) => {
    const res = await api.login({ email, password });
    setToken(res.access_token);
    setUser(res.user);
    localStorage.setItem("mediscribe_token", res.access_token);
    localStorage.setItem("mediscribe_user", JSON.stringify(res.user));
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    localStorage.removeItem("mediscribe_token");
    localStorage.removeItem("mediscribe_user");
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, logout }}>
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
