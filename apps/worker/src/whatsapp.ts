import type { MenuAlertMessage, SendMenuAlert, SendResult } from "@citfood/db";

export interface WhatsAppConfig {
  token: string;
  phoneNumberId: string;
  template: string;
  apiUrl: string;
  maxPerDay: number;
}

/** Envio desligado enquanto faltar qualquer dado da conta. */
export function whatsAppConfig(env: NodeJS.ProcessEnv): WhatsAppConfig | null {
  const get = (k: string) => env[k]?.trim() ?? "";
  const token = get("WHATSAPP_TOKEN");
  const phoneNumberId = get("WHATSAPP_PHONE_NUMBER_ID");
  const template = get("WHATSAPP_MENU_TEMPLATE");
  if (!token || !phoneNumberId || !template) return null;
  const max = Number(get("WHATSAPP_MAX_PER_DAY") || 200);
  return {
    token,
    phoneNumberId,
    template,
    apiUrl: get("WHATSAPP_API_URL") || "https://graph.facebook.com/v26.0",
    maxPerDay: Number.isInteger(max) && max >= 0 ? max : 200,
  };
}

/** Modelo: "Oi, {{1}}! Hoje na {{2}} tem: {{3}}. ..." com um botão de link terminado em {{1}} (o endereço da loja). */
export const templateBody = (template: string, m: MenuAlertMessage) => ({
  messaging_product: "whatsapp",
  to: m.to,
  type: "template",
  template: {
    name: template,
    language: { code: "pt_BR" },
    components: [
      { type: "body", parameters: [m.customerName.trim().split(/\s+/)[0]!, m.storeName, m.menu].map((text) => ({ type: "text", text })) },
      { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: m.storeSlug }] },
    ],
  },
});

const STOPPED = 131050; // a pessoa desligou mensagens de marketing
/** Erros da pessoa ou da mensagem: não adianta repetir hoje. Os demais 4xx são da conta e param a rodada. */
const PERSONAL = new Set([131026, 131047, 131049, 131051, 130472, 131021]);

/** API oficial da Meta. Só repete o que com certeza não saiu. */
export const createSender =
  (config: WhatsAppConfig, request: typeof fetch = fetch): SendMenuAlert =>
  async (m): Promise<SendResult> => {
    const res = await request(`${config.apiUrl}/${config.phoneNumberId}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
      body: JSON.stringify(templateBody(config.template, m)),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return { status: "sent" };
    const body = (await res.json().catch(() => null)) as { error?: { code?: number; message?: string } } | null;
    const code = body?.error?.code ?? 0;
    const error = `WhatsApp ${res.status}/${code}: ${body?.error?.message ?? "sem detalhe"}`;
    if (code === STOPPED) return { status: "stopped", error };
    // Em 5xx a mensagem pode ter saído: melhor faltar uma do que repetir.
    if (PERSONAL.has(code) || res.status >= 500) return { status: "failed", error };
    return { status: "retry", error };
  };
