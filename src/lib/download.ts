/** JSON.stringify that writes BigInt as a decimal string instead of throwing. */
export function toJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2);
}

/** Trigger a browser download of `value` as a pretty-printed JSON file. */
export function downloadJson(filename: string, value: unknown) {
  const blob = new Blob([toJson(value)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
