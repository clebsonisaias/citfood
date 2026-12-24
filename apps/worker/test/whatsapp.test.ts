import { describe, expect, it, vi } from "vitest";
import { createSender, whatsAppConfig } from "../src/whatsapp.js";

const env = { WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_MENU_TEMPLATE: "cardapio" };
const message = { to: "5598988887777", customerName: "Ana Maria", storeName: "Loja", storeSlug: "loja", menu: "Feijão: Preto" };
const answering = (status: number, code?: number) =>
  vi.fn(async () => new Response(JSON.stringify(code ? { error: { code, message: "x" } } : {}), { status }));

describe("envio pela API do WhatsApp", () => {
  it("fica desligado se faltar um dado da conta", () => {
    expect(whatsAppConfig({ ...env, WHATSAPP_TOKEN: " " })).toBeNull();
    expect(whatsAppConfig(env)).toMatchObject({ maxPerDay: 200 });
    expect(whatsAppConfig({ ...env, WHATSAPP_MAX_PER_DAY: "0" })).toMatchObject({ maxPerDay: 0 });
  });
  it("monta o modelo com primeiro nome, loja, cardápio e link", async () => {
    const request = answering(200);
    expect(await createSender(whatsAppConfig(env)!, request as never)(message)).toEqual({ status: "sent" });
    const [url, init] = request.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/v\d+\.0\/123\/messages$/);
    const { template } = JSON.parse(init.body as string);
    expect(template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual(["Ana", "Loja", "Feijão: Preto"]);
    expect(template.components[1].parameters[0].text).toBe("loja");
  });
  it("separa bloqueio da pessoa, erro da mensagem e problema da conta", async () => {
    const result = async (status: number, code?: number) =>
      (await createSender(whatsAppConfig(env)!, answering(status, code) as never)(message)).status;
    expect(await result(400, 131050)).toBe("stopped");
    expect(await result(400, 131049)).toBe("failed");
    expect(await result(500)).toBe("failed");
    expect(await result(401, 190)).toBe("retry");
    expect(await result(429, 130429)).toBe("retry");
  });
});
