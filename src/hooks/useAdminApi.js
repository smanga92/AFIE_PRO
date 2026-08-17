/**
 * AFIE Admin API Client Hook
 *
 * Provides all admin API interactions as clean async functions.
 * Manages authentication state in React component state only —
 * no token is stored in localStorage or JS-accessible memory.
 *
 * The session lives in an httpOnly cookie managed by the browser.
 * `isAuthenticated` is derived by probing /api/admin/session on mount.
 */

import { useState, useEffect, useCallback } from 'react';

const API = import.meta.env.VITE_API_URL ?? '';

async function req(method, path, body) {
  const opts = {
    method,
    credentials: 'include',   // send httpOnly cookie
    headers:     {},
  };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res  = await fetch(`${API}${path}`, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export function useAdminApi() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authChecked,     setAuthChecked]     = useState(false);

  // On mount, probe the session endpoint to restore auth state
  useEffect(() => {
    req('GET', '/api/admin/session')
      .then(() => setIsAuthenticated(true))
      .catch(() => setIsAuthenticated(false))
      .finally(() => setAuthChecked(true));
  }, []);

  const login  = useCallback(async (password) => {
    await req('POST', '/api/admin/login', { password });
    setIsAuthenticated(true);
  }, []);

  const logout = useCallback(async () => {
    await req('POST', '/api/admin/logout').catch(() => {});
    setIsAuthenticated(false);
  }, []);

  // Config
  const getConfig        = () => req('GET',  '/api/admin/config');
  const saveConfig       = (config, reason) => req('PUT', '/api/admin/config', { config, reason });
  const exportConfig     = async () => {
    const res = await fetch(`${API}/api/admin/config/export`, { credentials: 'include' });
    if (!res.ok) throw new Error('Export failed');
    return res.json();
  };
  const importConfig     = (data) => req('POST', '/api/admin/config/import', data);

  // Version history
  const getVersions      = () => req('GET',  '/api/admin/versions');
  const getVersionDetail = (n) => req('GET',  `/api/admin/versions/${n}`);
  const restoreVersion   = (n) => req('POST', `/api/admin/versions/${n}/restore`);

  // Sources
  const getSources       = () => req('GET',  '/api/admin/sources');
  const updateSource     = (id, data) => req('PUT', `/api/admin/sources/${id}`, data);
  const addSource        = (data) => req('POST', '/api/admin/sources', data);
  const testSource       = (url, type, backupUrls) => req('POST', '/api/admin/sources/test', { url, type, backupUrls });

  // Providers
  const getProviders          = () => req('GET',  '/api/admin/providers');
  const updateProvider        = (id, data) => req('PUT', `/api/admin/providers/${id}`, data);
  const setActiveProvider     = (providerId) => req('PUT', '/api/admin/providers/active', { providerId });
  const testProvider          = (providerId, apiKey) => req('POST', '/api/admin/providers/test', { providerId, apiKey });
  const testCurrentProvider   = (providerId) => req('POST', '/api/admin/providers/test-current', { providerId });

  // Secrets
  const getSecretsMeta   = () => req('GET',  '/api/admin/secrets/meta');
  const saveSecret       = (key, value) => req('POST', '/api/admin/secrets', { key, value });

  // Audit
  const getAudit         = (limit = 100) => req('GET', `/api/admin/audit?limit=${limit}`);

  // Diagnostics
  const runDiagnostics   = () => req('POST', '/api/admin/diagnostics/run');

  // Factory reset
  const factoryReset     = (clearSecrets = false) =>
    req('POST', '/api/admin/config/reset', { confirm: 'RESET', clearSecrets });

  return {
    isAuthenticated, authChecked,
    login, logout,
    getConfig, saveConfig, exportConfig, importConfig,
    getVersions, getVersionDetail, restoreVersion,
    getSources, updateSource, addSource, testSource,
    getProviders, updateProvider, setActiveProvider, testProvider, testCurrentProvider,
    getSecretsMeta, saveSecret,
    getAudit,
    runDiagnostics,
    factoryReset,
  };
}
