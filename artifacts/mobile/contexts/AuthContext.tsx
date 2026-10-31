import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { setAuthTokenGetter } from "@workspace/api-client-react";
import { configureApiClient, apiFetch } from "@/lib/apiClient";

const TOKEN_KEY = "ks_jwt_token";
const USER_KEY = "ks_user_data";

interface User {
  user_id: string;
  username: string;
  email: string;
  ckd_stage: number;
  dialysis_type?: string;
  weight_kg: number;
}

interface AuthState {
  token: string | null;
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
}

interface AuthContextValue extends AuthState {
  login: (email: string, password: string) => Promise<void>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => Promise<void>;
}

export type NutrientLevel = "low" | "standard" | "high";

export interface RegisterData {
  username: string;
  email: string;
  password: string;
  /** Whole years; 100 means "100 or older". */
  age: number;
  gender: "male" | "female" | "other";
  weight_kg: number;
  ckd_stage: number;
  dialysis_type?: "hemodialysis" | "peritoneal" | "home" | "none";
  calories_level?: NutrientLevel;
  protein_level?: NutrientLevel;
  potassium_level?: NutrientLevel;
  phosphorus_level?: NutrientLevel;
  sodium_level?: NutrientLevel;
  fluid_level?: NutrientLevel;
  food_exclusions?: string[];
  comorbidities?: Array<{ comorbidity_name: string; severity?: "mild" | "moderate" | "severe" }>;
  top_cuisines?: Array<{ cuisine_name: string; priority_rank: number }>;
}

async function secureGet(key: string): Promise<string | null> {
  if (Platform.OS === "web") return localStorage.getItem(key);
  return SecureStore.getItemAsync(key);
}

async function secureSet(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") { localStorage.setItem(key, value); return; }
  return SecureStore.setItemAsync(key, value);
}

async function secureDelete(key: string): Promise<void> {
  if (Platform.OS === "web") { localStorage.removeItem(key); return; }
  return SecureStore.deleteItemAsync(key);
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const tokenRef = useRef<string | null>(null);

  const getToken = useCallback((): string | null => tokenRef.current, []);

  const doLogout = useCallback(async () => {
    tokenRef.current = null;
    setToken(null);
    setUser(null);
    await Promise.all([secureDelete(TOKEN_KEY), secureDelete(USER_KEY)]);
  }, []);

  useEffect(() => {
    setAuthTokenGetter(getToken);
    configureApiClient({ tokenGetter: getToken, onUnauthorized: doLogout });
  }, [getToken, doLogout]);

  useEffect(() => {
    async function loadAuth() {
      try {
        const [storedToken, storedUser] = await Promise.all([
          secureGet(TOKEN_KEY),
          secureGet(USER_KEY),
        ]);
        if (storedToken && storedUser) {
          const restoredUser: User = JSON.parse(storedUser);
          tokenRef.current = storedToken;
          setToken(storedToken);
          setUser(restoredUser);
        }
      } catch {
        // ignore
      } finally {
        setIsLoading(false);
      }
    }
    loadAuth();
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiFetch<{ token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    await Promise.all([
      secureSet(TOKEN_KEY, data.token),
      secureSet(USER_KEY, JSON.stringify(data.user)),
    ]);
    tokenRef.current = data.token;
    setToken(data.token);
    setUser(data.user);
  }, []);

  const register = useCallback(async (registerData: RegisterData) => {
    const { comorbidities, top_cuisines, ...coreData } = registerData;

    const data = await apiFetch<{ token: string; user: User }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(coreData),
    });

    await Promise.all([
      secureSet(TOKEN_KEY, data.token),
      secureSet(USER_KEY, JSON.stringify(data.user)),
    ]);
    tokenRef.current = data.token;
    setToken(data.token);
    setUser(data.user);

    const authHeader = { Authorization: `Bearer ${data.token}` };

    if (comorbidities && comorbidities.length > 0) {
      await Promise.all(
        comorbidities.map((c) =>
          apiFetch("/api/preferences/comorbidities", {
            method: "POST",
            headers: authHeader,
            body: JSON.stringify(c),
          })
        )
      );
    }

    if (top_cuisines && top_cuisines.length > 0) {
      await apiFetch("/api/preferences", {
        method: "POST",
        headers: authHeader,
        body: JSON.stringify({ top_cuisines }),
      });
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        isLoading,
        isAuthenticated: !!token,
        login,
        register,
        logout: doLogout,
      }}
    >
      {/* Protected pages must not send requests before stored auth is ready. */}
      {isLoading ? null : children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
