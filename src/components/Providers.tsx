"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DEFAULT_NETWORK, NETWORKS, type NetworkConfig, type NetworkId } from "@/lib/config";
import { disconnect } from "@/lib/api";

// ----- Storage helpers (storage can be blocked; never let it break the page) -----

function load<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

// ----- Network -----

interface StoredNetwork {
  id: NetworkId;
  custom?: { rpcUrl: string; indexerUrl: string | null };
}

interface NetworkCtx {
  network: NetworkConfig;
  setNetwork: (id: NetworkId, custom?: { rpcUrl: string; indexerUrl: string | null }) => void;
  ready: boolean;
}

const NetworkContext = createContext<NetworkCtx | null>(null);

function resolve(stored: StoredNetwork | null): NetworkConfig {
  if (stored?.id === "custom" && stored.custom?.rpcUrl) {
    return { id: "custom", name: "Custom", rpcUrl: stored.custom.rpcUrl, indexerUrl: stored.custom.indexerUrl };
  }
  const id = stored?.id && stored.id !== "custom" ? stored.id : DEFAULT_NETWORK;
  return NETWORKS[id as keyof typeof NETWORKS] ?? NETWORKS.local;
}

const NETWORK_KEY = "qtm-explorer:network";
const THEME_KEY = "qtm-explorer:theme";

export type Theme = "dark" | "light";

interface ThemeCtx {
  theme: Theme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeCtx | null>(null);

export function Providers({ children }: { children: React.ReactNode }) {
  const [network, setNetworkState] = useState<NetworkConfig>(() => resolve(null));
  const [ready, setReady] = useState(false);
  const [theme, setTheme] = useState<Theme>("dark");

  // Read persisted choices after mount (localStorage is not available during SSR,
  // and reading it during render would cause a hydration mismatch).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNetworkState(resolve(load<StoredNetwork>(NETWORK_KEY)));
    setTheme((document.documentElement.dataset.theme as Theme) || "dark");
    setReady(true);
  }, []);

  const setNetwork = useCallback(
    (id: NetworkId, custom?: { rpcUrl: string; indexerUrl: string | null }) => {
      const next = resolve({ id, custom });
      if (next.rpcUrl !== network.rpcUrl) disconnect(network.rpcUrl);
      save(NETWORK_KEY, { id, custom });
      setNetworkState(next);
    },
    [network.rpcUrl]
  );

  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      save(THEME_KEY, next);
      return next;
    });
  }, []);

  const netValue = useMemo(() => ({ network, setNetwork, ready }), [network, setNetwork, ready]);
  const themeValue = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme]);

  return (
    <ThemeContext.Provider value={themeValue}>
      <NetworkContext.Provider value={netValue}>{children}</NetworkContext.Provider>
    </ThemeContext.Provider>
  );
}

/**
 * Renders page content once the persisted network is known, keyed on the
 * endpoints so every page remounts (and refetches) cleanly on a network switch.
 */
export function NetworkGate({ children }: { children: React.ReactNode }) {
  const { network, ready } = useNetwork();
  if (!ready) return null;
  return <div key={network.rpcUrl + "|" + (network.indexerUrl ?? "")}>{children}</div>;
}

export function useNetwork(): NetworkCtx {
  const ctx = useContext(NetworkContext);
  if (!ctx) throw new Error("useNetwork outside Providers");
  return ctx;
}

export function useTheme(): ThemeCtx {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme outside Providers");
  return ctx;
}

/** Inline script for <head>: apply the saved theme before first paint (no flash). */
export const THEME_INIT_SCRIPT = `(function(){try{var t=JSON.parse(localStorage.getItem('${THEME_KEY}'));if(t!=='light'&&t!=='dark'){t=window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'}document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme='dark'}})();`;
