"use client";
import { useSyncExternalStore } from "react";

/** Valor guardado no aparelho (localStorage) e igual em todas as telas e abas abertas. */
export function persistent<T>(key: string, initial: T) {
  const listeners = new Set<() => void>();
  let raw: string | null | undefined;
  let value = initial;

  const read = (): T => {
    let next: string | null = null;
    try {
      next = localStorage.getItem(key);
    } catch {
      return value; // navegador sem armazenamento: vale só nesta visita
    }
    if (next !== raw) {
      raw = next;
      try {
        value = next === null ? initial : (JSON.parse(next) as T);
      } catch {
        value = initial;
      }
    }
    return value;
  };
  const set = (v: T) => {
    value = v;
    try {
      raw = JSON.stringify(v);
      localStorage.setItem(key, raw);
    } catch {
      /* segue em memória */
    }
    listeners.forEach((l) => l());
  };
  const subscribe = (l: () => void) => {
    listeners.add(l);
    window.addEventListener("storage", l);
    return () => {
      listeners.delete(l);
      window.removeEventListener("storage", l);
    };
  };
  return { get: read, set, use: () => useSyncExternalStore(subscribe, read, () => initial) };
}

/** Endereço de entrega escolhido (só o id; os dados ficam na conta). */
export const chosenAddress = persistent<string | null>("cf-address", null);
