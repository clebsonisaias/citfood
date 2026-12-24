"use client";
import { useState } from "react";
import { Button, Dialog, ErrorNote, Field } from "@/components/ui";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";

export function PasswordDialog({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, setError, run } = useAction();
  return (
    <Dialog title="Trocar senha" onClose={onClose}>
      {done ? (
        <div className="flex flex-col gap-4">
          <p role="status" className="text-sm">
            Senha trocada. Os outros aparelhos saíram da sua conta.
          </p>
          <Button onClick={onClose}>Voltar ao perfil</Button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!current) return setError("Digite sua senha atual.");
            if (next.length < 10) return setError("Use pelo menos 10 caracteres na senha nova.");
            void run(async () => {
              await api("/auth/password", { method: "POST", body: { current, next } });
              setDone(true);
            });
          }}
        >
          <Field label="Senha atual" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
          <Field label="Senha nova" type="password" autoComplete="new-password" required hint="Mínimo de 10 caracteres." value={next} onChange={(e) => setNext(e.target.value)} />
          <ErrorNote error={error} />
          <Button type="submit" busy={busy}>
            Trocar senha
          </Button>
        </form>
      )}
    </Dialog>
  );
}
