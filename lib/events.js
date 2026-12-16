// Per-workspace Server-Sent Events bus for live dashboard updates.
const listeners = new Map(); // wsId -> Set(res)

export function subscribe(wsId, res) {
  if (!listeners.has(wsId)) listeners.set(wsId, new Set());
  listeners.get(wsId).add(res);
  res.on("close", () => listeners.get(wsId)?.delete(res));
}
export function emit(wsId, type, data) {
  const payload = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of listeners.get(wsId) || []) res.write(payload);
}
