import crypto from "crypto";

const SECRET = process.env.APP_SECRET || "dev-insecure-secret-change-me";
const KEY = crypto.createHash("sha256").update(SECRET).digest();

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}
export function verifyPassword(pw, stored) {
  const [s, h] = stored.split(":");
  const hash = crypto.scryptSync(pw, Buffer.from(s, "hex"), 64);
  return crypto.timingSafeEqual(hash, Buffer.from(h, "hex"));
}
// AES-256-GCM for API keys and OAuth tokens at rest
export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}
export function decrypt(blob) {
  if (!blob) return null;
  const [iv, tag, enc] = blob.split(".").map((s) => Buffer.from(s, "base64url"));
  const d = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}
export const token = () => crypto.randomBytes(32).toString("base64url");
