/** Remove máscara e padroniza maiúsculas. */
export const normalizeDocument = (value: string) => value.replace(/[.\-/\s]/g, "").toUpperCase();

function isValidCpf(d: string): boolean {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  const digit = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    return ((sum * 10) % 11) % 10;
  };
  return digit(9) === Number(d[9]) && digit(10) === Number(d[10]);
}

/** Aceita o CNPJ numérico e o alfanumérico (12 posições A–Z/0–9 + 2 dígitos; valor do caractere = ASCII − 48). */
function isValidCnpj(d: string): boolean {
  if (!/^[A-Z0-9]{12}\d{2}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
  const digit = (len: number) => {
    let sum = 0;
    let weight = 2;
    for (let i = len - 1; i >= 0; i--) {
      sum += (d.charCodeAt(i) - 48) * weight;
      weight = weight === 9 ? 2 : weight + 1;
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return digit(12) === Number(d[12]) && digit(13) === Number(d[13]);
}

export function isValidDocument(value: string): boolean {
  const d = normalizeDocument(value);
  return d.length === 11 ? isValidCpf(d) : isValidCnpj(d);
}
