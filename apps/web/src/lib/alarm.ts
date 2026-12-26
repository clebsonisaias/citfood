"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** Três bipes curtos e altos, gerados na hora (sem arquivo de áudio). */
function ring(ctx: AudioContext) {
  [0, 0.28, 0.56].forEach((at, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = ctx.currentTime + at;
    osc.type = "square";
    osc.frequency.value = i === 2 ? 1175 : 880;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.25);
  });
}

/** Dois tons graves, uma vez: atraso não deve ser confundido com pedido novo. */
function lowTone(ctx: AudioContext) {
  [0, 0.4].forEach((at) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = ctx.currentTime + at;
    osc.type = "triangle";
    osc.frequency.value = 330;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.5, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.36);
  });
}

const EVERY_MS = 2_500;

/**
 * Alerta de pedido novo: toca até a loja responder. O navegador só libera som depois de um toque na página,
 * então `ready` diz se já pode tocar e `enable` deve ser chamado num clique.
 */
export function useAlarm(ringing: boolean, everyMs = EVERY_MS) {
  const ctx = useRef<AudioContext | null>(null);
  const [ready, setReady] = useState(false);

  const enable = useCallback(async (test = false) => {
    ctx.current ??= new AudioContext();
    const c = ctx.current;
    c.onstatechange = () => setReady(c.state === "running");
    await c.resume();
    setReady(c.state === "running");
    if (test && c.state === "running") ring(c);
  }, []);

  // Qualquer toque na página libera (ou religa) o som. É no "click", e não ao encostar: o aviso de som desligado
  // some nessa hora, a tela sobe e o toque no botão se perderia.
  useEffect(() => {
    const unlock = () => void enable();
    window.addEventListener("click", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("click", unlock);
      window.removeEventListener("keydown", unlock);
      void ctx.current?.close();
      ctx.current = null;
    };
  }, [enable]);

  useEffect(() => {
    if (!ringing) return;
    const play = () => {
      if (ctx.current?.state === "running") ring(ctx.current);
      navigator.vibrate?.(300);
    };
    play();
    const timer = setInterval(play, everyMs);
    return () => clearInterval(timer);
  }, [ringing, ready, everyMs]);

  const warn = useCallback(() => {
    if (ctx.current?.state === "running") lowTone(ctx.current);
  }, []);

  /** O toque de pedido novo, uma vez só. */
  const chime = useCallback(() => {
    if (ctx.current?.state === "running") ring(ctx.current);
    navigator.vibrate?.(300);
  }, []);

  return { ready, enable, warn, chime };
}

/** Mantém a tela acesa enquanto a loja está aberta, quando o aparelho permite. */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let live = true;
    const request = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const l = await navigator.wakeLock.request("screen");
        if (live) lock = l;
        else await l.release();
      } catch {
        /* bateria fraca ou sem permissão */
      }
    };
    void request();
    document.addEventListener("visibilitychange", request);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", request);
      void lock?.release();
    };
  }, [on]);
}
