import { describe, expect, it } from "vitest";
import { registerSchema } from "../src/schemas.js";

describe("schemas", () => {
  it("normaliza e-mail e valida senha", () => {
    const r = registerSchema.parse({ name: "Ana", email: "  ANA@Exemplo.com ", password: "senha-segura-123" });
    expect(r.email).toBe("ana@exemplo.com");
    expect(registerSchema.safeParse({ name: "Ana", email: "x", password: "123" }).success).toBe(false);
  });
});
