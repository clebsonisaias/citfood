import type { FastifyReply } from "fastify";
import type { z } from "zod";
import { haversineMeters, type AddressInput, type LatLng } from "@citfood/shared";
import { GeocoderUnavailableError, type Geocoder } from "./geocoder.js";

/** Erro de negócio com código estável para o app traduzir em mensagem. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw new HttpError(400, "VALIDATION", { issues: r.error.issues });
  return r.data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Um id malformado não existe: responde 404 em vez de erro do banco. */
export function parseId(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new HttpError(404, "NOT_FOUND");
  return value;
}

export const sendError = (reply: FastifyReply, e: HttpError) =>
  reply.code(e.statusCode).send({ error: e.code, ...e.details });

/** Diferença aceita entre o GPS e o endereço escrito: o mapa pode achar outro trecho de uma avenida longa. */
const MAX_GPS_GAP_M = 3_000;

/**
 * Ponto de entrega do cliente. O GPS vem do aparelho e pode ser forjado para pagar menos taxa, então ele só vale
 * se bater com o endereço escrito. Se o mapa não acha a rua, aceita o GPS sem confirmação, e a loja é avisada.
 */
export async function resolveDeliveryPoint(geocoder: Geocoder, a: AddressInput): Promise<LatLng & { locationVerified: boolean }> {
  if (!a.coords) return { ...(await resolveCoords(geocoder, a)), locationVerified: true };
  const written = await geocoder.locate(a).catch((e: unknown) => {
    if (e instanceof GeocoderUnavailableError) return null;
    throw e;
  });
  if (written && haversineMeters(written, a.coords) > MAX_GPS_GAP_M) throw new HttpError(422, "LOCATION_MISMATCH");
  return { ...a.coords, locationVerified: !!written };
}

/** Usa o GPS informado ou localiza pelo endereço escrito. */
export async function resolveCoords(geocoder: Geocoder, a: AddressInput): Promise<LatLng> {
  if (a.coords) return a.coords;
  try {
    const point = await geocoder.locate(a);
    if (point) return point;
  } catch (e) {
    if (e instanceof GeocoderUnavailableError) throw new HttpError(503, "GEOCODER_UNAVAILABLE");
    throw e;
  }
  throw new HttpError(422, "ADDRESS_NOT_FOUND");
}
