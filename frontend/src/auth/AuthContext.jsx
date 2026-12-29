import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, setAccessToken } from '../api/axiosClient.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        // Silent bootstrap using HttpOnly refresh cookie (accessToken stays in memory only!)
        const { data } = await api.post('/auth/refresh');
        if (!active) return;
        setAccessToken(data.accessToken);
        setUser(data.user);
      } catch {
        setAccessToken(null);
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = async (payload) => {
    const { data } = await api.post('/auth/login', payload);
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  };

  const signupFirm = async (payload) => {
    const { data } = await api.post('/auth/signup-firm', payload);
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  };

  const acceptInvite = async (payload) => {
    const { data } = await api.post('/auth/invites/accept', payload);
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, signupFirm, acceptInvite, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
