import { API, ApiError, api } from "./api";

export const photoUrl = (id: string, size: "large" | "thumb") => `${API}/photos/${id}/${size}`;

const MAX_SIDE = 1600;

/**
 * Reduz a foto no aparelho antes de enviar: a do celular tem vários MB. Também converte os formatos que só o próprio
 * aparelho abre, como o HEIC do iPhone.
 */
export async function preparePhoto(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.88));
    if (!blob) throw new Error("sem imagem");
    return blob;
  } catch {
    throw new ApiError(422, "PHOTO_INVALID");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const sendPhoto = (path: string, photo: Blob | null) =>
  photo ? api(path, { method: "PUT", body: photo }) : api(path, { method: "DELETE" });
