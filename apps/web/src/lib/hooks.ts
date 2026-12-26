"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { API, ApiError, api, type PublicUser } from "./api";

/** Usuário logado: `undefined` enquanto carrega, `null` se ninguém entrou. */
export function useSession() {
  const [user, setUser] = useState<PublicUser | null | undefined>(undefined);
  const [offline, setOffline] = useState(false);
  const load = useCallback(() => {
    setOffline(false);
    api<{ user: PublicUser }>("/auth/me")
      .then((r) => setUser(r.user))
      .catch((e) => (e instanceof ApiError && e.status === 401 ? setUser(null) : setOffline(true)));
  }, []);
  useEffect(load, [load]);
  return { user, offline, retry: load };
}

let shared: { socket: Socket; users: number } | null = null;

/** Uma conexão por aba, aberta enquanto alguma tela precisar dela. */
function acquireSocket() {
  shared ??= { socket: io(API, { withCredentials: true, transports: ["websocket"] }), users: 0 };
  shared.users++;
  const { socket } = shared;
  if (shared.users === 1)
    // Trocar a senha em outra aba derruba a conexão pelo servidor, e o socket.io não volta sozinho nesse caso.
    socket.on("disconnect", (reason) => {
      if (reason === "io server disconnect") setTimeout(() => shared?.socket === socket && socket.connect(), 2_000);
    });
  return {
    socket,
    release: () => {
      if (shared && --shared.users === 0) {
        shared.socket.close();
        shared = null;
      }
    },
  };
}

/** Busca `path` e repete a cada `everyMs`, para telas abertas sem conta, que não recebem avisos em tempo real. */
export function usePolling<T>(path: string | null, everyMs: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const latest = useRef(0);
  const reload = useCallback(async () => {
    if (!path) return;
    const turn = ++latest.current;
    try {
      const next = await api<T>(path);
      if (turn !== latest.current) return;
      setData(next);
      setError(null);
    } catch (e) {
      if (turn === latest.current) setError(e);
    }
  }, [path]);
  useEffect(() => {
    void reload();
    const timer = setInterval(() => document.visibilityState === "visible" && void reload(), everyMs);
    return () => {
      latest.current++;
      clearInterval(timer);
    };
  }, [reload, everyMs]);
  return { data, error, reload };
}

/**
 * Busca `path` e mantém atualizado: na hora quando chega aviso de pedido, ao voltar para a tela e,
 * como garantia se o aviso falhar, a cada `everyMs`. O salão tem avisos próprios (`dining`).
 */
export function useLive<T>(path: string | null, everyMs: number, event: "order" | "dining" = "order") {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (!path) return;
    const turn = ++latest.current;
    try {
      const next = await api<T>(path);
      if (turn !== latest.current) return; // uma busca mais nova já saiu
      setData(next);
      setError(null);
    } catch (e) {
      if (turn === latest.current) setError(e);
    }
  }, [path]);

  useEffect(() => {
    if (!path) return;
    void reload();
    const { socket, release } = acquireSocket();
    const refresh = () => void reload();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    socket.on(event, refresh);
    socket.on("connect", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(refresh, everyMs);
    return () => {
      latest.current++;
      clearInterval(timer);
      socket.off(event, refresh);
      socket.off("connect", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisible);
      release();
    };
  }, [path, everyMs, event, reload]);

  return { data, error, reload };
}

/** Hora do servidor, atualizada a cada `everyMs`: o relógio do aparelho pode estar errado. */
export function useServerNow(serverNow: string | undefined, everyMs = 5_000) {
  const skew = useMemo(() => (serverNow ? Date.parse(serverNow) - Date.now() : 0), [serverNow]);
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return useMemo(() => new Date(tick + skew), [tick, skew]);
}

/** Executa uma ação por vez e guarda o erro para mostrar na tela. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const running = useRef(false);
  const run = useCallback(async (fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}
