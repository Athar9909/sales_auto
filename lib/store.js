// Tiny JSON-file store. Swap for Postgres/SQLite in production.
import fs from "fs";
import path from "path";
import crypto from "crypto";

const DATA_DIR = process.env.DATA_DIR || path.resolve("data");
const FILE = path.join(DATA_DIR, "db.json");
fs.mkdirSync(DATA_DIR, { recursive: true });

const empty = { users: {}, sessions: {}, workspaces: {}, approvals: {}, activity: [], content: {}, oauthStates: {} };
let db = fs.existsSync(FILE) ? { ...empty, ...JSON.parse(fs.readFileSync(FILE, "utf8")) } : structuredClone(empty);

let timer = null;
export function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const tmp = FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, FILE);
  }, 100);
}

export const id = (prefix) => `${prefix}_${crypto.randomBytes(9).toString("base64url")}`;
export const now = () => new Date().toISOString();
export default db;
export function getDb() { return db; }
