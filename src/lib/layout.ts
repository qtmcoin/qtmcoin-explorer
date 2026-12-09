// Byte-level layout of a SCALE-encoded extrinsic, for the "Raw data" view.
//
// Pure functions (no @polkadot imports) so they can be unit-tested. The caller
// supplies the encoded parts; a layout is only returned when the parts
// re-assemble to exactly the original bytes — never a guessed structure.

export interface RawPart {
  label: string;
  bytes: Uint8Array;
  note?: string;
}

export interface LayoutSegment {
  label: string;
  offset: number;
  length: number;
  hex: string;
  note?: string;
}

export function toHex(bytes: Uint8Array): string {
  let s = "0x";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

export function fromHex(hex: string): Uint8Array {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (h.length % 2 !== 0 || /[^0-9a-fA-F]/.test(h)) throw new Error("invalid hex");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** Number of bytes a SCALE compact integer occupies, read from its first byte(s). */
export function compactByteLength(bytes: Uint8Array, offset = 0): number {
  const b = bytes[offset];
  if (b === undefined) throw new Error("compact: out of range");
  switch (b & 0b11) {
    case 0b00:
      return 1;
    case 0b01:
      return 2;
    case 0b10:
      return 4;
    default:
      return 1 + (b >> 2) + 4;
  }
}

/** Decode a SCALE compact unsigned integer starting at `offset`. */
export function decodeCompact(bytes: Uint8Array, offset = 0): bigint {
  const len = compactByteLength(bytes, offset);
  if (offset + len > bytes.length) throw new Error("compact: truncated");
  const mode = bytes[offset] & 0b11;
  if (mode === 0b11) {
    let v = 0n;
    for (let i = len - 1; i >= 1; i--) v = (v << 8n) | BigInt(bytes[offset + i]);
    return v;
  }
  let v = 0n;
  for (let i = len - 1; i >= 0; i--) v = (v << 8n) | BigInt(bytes[offset + i]);
  return v >> 2n;
}

/**
 * Lay `parts` out end to end. Returns null unless their concatenation equals
 * `raw` byte for byte, so a layout shown to users is always exact.
 */
export function assembleLayout(raw: Uint8Array, parts: RawPart[]): LayoutSegment[] | null {
  let offset = 0;
  const out: LayoutSegment[] = [];
  for (const p of parts) {
    if (offset + p.bytes.length > raw.length) return null;
    for (let i = 0; i < p.bytes.length; i++) if (raw[offset + i] !== p.bytes[i]) return null;
    out.push({ label: p.label, offset, length: p.bytes.length, hex: toHex(p.bytes), note: p.note });
    offset += p.bytes.length;
  }
  return offset === raw.length ? out : null;
}

/** Describe the extrinsic version byte (top bit = signed, low 7 bits = format version). */
export function describeVersionByte(b: number): string {
  return `${b & 0x80 ? "signed" : "unsigned"}, extrinsic format v${b & 0x7f}`;
}
