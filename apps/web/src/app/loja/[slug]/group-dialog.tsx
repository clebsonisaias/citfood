"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDay, formatSlotTime, storeTimeZone } from "@citfood/shared";
import { Button, Dialog, ErrorNote, Field, SelectField, SignInPrompt } from "@/components/ui";
import { api, type PublicStore, type StoreSchedule } from "@/lib/api";
import { useAction } from "@/lib/hooks";

export function GroupDialog({ store, schedule, signedIn, onClose }: { store: PublicStore; schedule: StoreSchedule; signedIn: boolean; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [day, setDay] = useState(schedule.days[0]!.day);
  const slots = schedule.days.find((d) => d.day === day)?.slots ?? [];
  const [slot, setSlot] = useState(slots[0]!);
  const { busy, error, run } = useAction();

  if (!signedIn)
    return (
      <Dialog title="Pedido de empresa" onClose={onClose}>
        <SignInPrompt next={`/loja/${store.slug}`} text="Só quem organiza precisa de conta. Os colegas entram pelo link." />
      </Dialog>
    );
  return (
    <Dialog title="Pedido de empresa" onClose={onClose}>
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const { group } = await api<{ group: { token: string } }>("/groups", {
              method: "POST",
              body: { storeId: store.id, title, scheduledFor: slot },
            });
            router.push(`/grupo/${group.token}`);
          });
        }}
      >
        <p className="text-sm text-muted">Você recebe um link para mandar aos colegas. Cada um monta a sua marmita, e tudo chega numa entrega só, com o nome de cada pessoa.</p>
        <Field label="Empresa ou turma" required minLength={2} maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
        <SelectField
          label="Dia"
          value={day}
          onChange={(e) => {
            setDay(e.target.value);
            setSlot(schedule.days.find((d) => d.day === e.target.value)!.slots[0]!);
          }}
        >
          {schedule.days.map((d) => (
            <option key={d.day} value={d.day}>
              {formatDay(d.day)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Horário da entrega" value={slot} onChange={(e) => setSlot(e.target.value)}>
          {slots.map((s) => (
            <option key={s} value={s}>
              {formatSlotTime(new Date(s), storeTimeZone(store.state))}
            </option>
          ))}
        </SelectField>
        <ErrorNote error={error} />
        <Button type="submit" busy={busy}>
          {busy ? "Criando link…" : "Criar link do pedido"}
        </Button>
      </form>
    </Dialog>
  );
}
