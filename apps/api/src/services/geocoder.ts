import { createHash } from "node:crypto";
import type { Redis } from "ioredis";
import type { AddressInput, LatLng } from "@citfood/shared";

export interface CepResult {
  street: string;
  neighborhood: string;
  city: string;
  state: string;
}
export type Locatable = Pick<AddressInput, "street" | "number" | "city" | "state">;

export interface Geocoder {
  /** Endereço de um CEP, ou null se não existir. */
  lookupCep(cep: string): Promise<CepResult | null>;
  /** Coordenadas de um endereço, ou null se a rua não for encontrada. */
  locate(address: Locatable): Promise<LatLng | null>;
}

export class GeocoderUnavailableError extends Error {}

const CACHE_TTL_S = 30 * 86_400;
const MAX_WAIT_MS = 6_000;
/** No Nominatim, 26 ou mais = rua, casa ou estabelecimento (abaixo disso é bairro ou cidade). */
const MIN_STREET_RANK = 26;

/**
 * CEP pelo ViaCEP e coordenadas pelo Nominatim.
 * Regras do Nominatim público (https://operations.osmfoundation.org/policies/nominatim/): no máximo 1 consulta
 * por segundo somando todos os usuários, User-Agent do app, cache, sem autocompletar e com crédito ao
 * OpenStreetMap. Só enviamos rua, número, cidade e UF; nunca nome, telefone ou complemento.
 */
export function createGeocoder(opts: { redis: Redis; nominatimUrl: string; viaCepUrl: string; userAgent: string }): Geocoder {
  const { redis } = opts;

  async function getJson(url: string): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { "user-agent": opts.userAgent, accept: "application/json" },
        signal: AbortSignal.timeout(5_000),
      });
    } catch (cause) {
      throw new GeocoderUnavailableError("Serviço de endereço fora do ar", { cause });
    }
    if (!res.ok) throw new GeocoderUnavailableError(`Serviço de endereço respondeu ${res.status}`);
    return res.json();
  }

  async function cached<T>(key: string, load: () => Promise<T | null>): Promise<T | null> {
    const hit = await redis.get(key);
    if (hit !== null) return JSON.parse(hit) as T | null;
    const value = await load();
    // "Não encontrado" expira antes: o mapa pode ser corrigido.
    await redis.set(key, JSON.stringify(value), "EX", value === null ? 3_600 : CACHE_TTL_S);
    return value;
  }

  /** Uma vaga por segundo, compartilhada entre todas as instâncias da API. */
  async function waitTurn() {
    const deadline = Date.now() + MAX_WAIT_MS;
    while (!(await redis.set("cf-geo:turn", "1", "PX", 1_100, "NX"))) {
      if (Date.now() > deadline) throw new GeocoderUnavailableError("Fila de endereços cheia");
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  return {
    lookupCep: (cep) =>
      cached(`cf-geo:cep:${cep}`, async () => {
        const r = (await getJson(`${opts.viaCepUrl}/ws/${cep}/json/`)) as Record<string, unknown>;
        if (r.erro) return null;
        const str = (v: unknown) => (typeof v === "string" ? v : "");
        return { street: str(r.logradouro), neighborhood: str(r.bairro), city: str(r.localidade), state: str(r.uf) };
      }),

    locate: (a) => {
      const params = new URLSearchParams({
        street: `${a.number} ${a.street}`,
        city: a.city,
        state: a.state,
        countrycodes: "br",
        format: "jsonv2",
        limit: "1",
      });
      const key = createHash("sha256").update(params.toString().toLowerCase()).digest("hex");
      return cached(`cf-geo:loc:${key}`, async () => {
        await waitTurn();
        const [hit] = (await getJson(`${opts.nominatimUrl}/search?${params}`)) as {
          lat: string;
          lon: string;
          place_rank?: number;
        }[];
        if (!hit || (hit.place_rank ?? 0) < MIN_STREET_RANK) return null;
        const point = { lat: Number(hit.lat), lng: Number(hit.lon) };
        return Number.isFinite(point.lat) && Number.isFinite(point.lng) ? point : null;
      });
    },
  };
}
