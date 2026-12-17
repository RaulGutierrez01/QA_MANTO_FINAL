"use strict";

/**
 * Servicio de autenticación de QA MANTO.
 * - Usuarios en users.json (fuera de las carpetas públicas /src y /data).
 * - Contraseñas con hash scrypt + sal aleatoria (nunca en texto plano).
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const db = require("./databricks-service");

const USERS_FILE = path.join(__dirname, "users.json");
const KEY_LEN = 64;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, KEY_LEN).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  try {
    const [algo, salt, hash] = String(stored || "").split("$");
    if (algo !== "scrypt" || !salt || !hash) return false;
    const expected = Buffer.from(hash, "hex");
    const actual = crypto.scryptSync(String(password), salt, expected.length);
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function loadUsers() {
  try {
    const parsed = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveUsers(users) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), "utf8");
}

function norm(value) {
  return String(value || "").trim().toLowerCase();
}

function publicUser(user) {
  return {
    username: user.username,
    email: user.email || "",
    name: user.name || user.username
  };
}

/** Crea o actualiza (misma clave de username) un usuario. */
function upsertUser({ username, email, name, password }) {
  if (!username || !password) {
    throw new Error("Usuario y contraseña son obligatorios.");
  }
  const users = loadUsers();
  const key = norm(username);
  const entry = {
    username: String(username).trim(),
    email: String(email || "").trim(),
    name: String(name || username).trim(),
    passwordHash: hashPassword(password)
  };
  const idx = users.findIndex(u => norm(u.username) === key);
  if (idx >= 0) users[idx] = entry;
  else users.push(entry);
  saveUsers(users);
  return entry;
}

/** Compara dos textos en tiempo constante (sin importar su longitud). */
function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Verifica la contraseña contra lo guardado en la columna password_hash.
 * Acepta formato scrypt$... (hash) o texto plano (como está hoy la tabla).
 */
function checkStoredPassword(password, stored) {
  const value = String(stored || "");
  if (!value) return { ok: false, plain: false };
  if (value.startsWith("scrypt$")) {
    return { ok: verifyPassword(password, value), plain: false };
  }
  if (/^\$2[aby]\$/.test(value)) {
    console.error("[AUTH] password_hash en bcrypt no está soportado todavía.");
    return { ok: false, plain: false };
  }
  return { ok: safeEqual(password, value), plain: true };
}

function dbUserToPublic(row) {
  return {
    username: row.username,
    email: row.email || "",
    name: row.full_name || row.username,
    role: row.role || ""
  };
}

/** Login contra Databricks. Devuelve usuario público, null (credenciales malas) o lanza error (fallo de conexión). */
async function authenticateDatabricks(identifier, password) {
  const row = await db.findUserByIdentifier(identifier);

  if (!row) {
    verifyPassword(password, "scrypt$00$00"); // igualar tiempos
    return null;
  }

  if (row.is_active === false || String(row.is_active).toLowerCase() === "false") {
    return null;
  }

  const { ok, plain } = checkStoredPassword(password, row.password_hash);
  if (!ok) return null;

  // Tareas posteriores: no deben impedir el acceso si fallan
  try {
    await db.updateLastLogin(row.user_id);
    if (plain && process.env.AUTH_UPGRADE_PLAINTEXT === "true") {
      await db.updatePasswordHash(row.user_id, hashPassword(password));
      console.log(`[AUTH] Contraseña de "${row.username}" migrada de texto plano a hash.`);
    }
  } catch (err) {
    console.error("[AUTH] No se pudo actualizar last_login/hash:", err.message);
  }

  return dbUserToPublic(row);
}

/** Login local (users.json). */
function authenticateLocal(identifier, password) {
  const id = norm(identifier);
  const users = loadUsers();
  const user = users.find(u => norm(u.username) === id || (u.email && norm(u.email) === id));

  const stored = user ? user.passwordHash : "scrypt$00$00";
  const ok = verifyPassword(password, stored);
  return user && ok ? publicUser(user) : null;
}

/**
 * Primero Databricks. Si Databricks no responde (error de conexión) y
 * AUTH_LOCAL_FALLBACK no es "false", prueba con users.json.
 * Si Databricks responde "credenciales incorrectas", NO se prueba el local.
 */
async function authenticate(identifier, password) {
  try {
    return await authenticateDatabricks(identifier, password);
  } catch (err) {
    console.error("[AUTH] Databricks no disponible:", err.message);
    if (process.env.AUTH_LOCAL_FALLBACK === "false") throw err;
    return authenticateLocal(identifier, password);
  }
}

/** Si no hay usuarios, crea el administrador inicial desde ADMIN_USER / ADMIN_PASSWORD. */
function seedAdminFromEnv() {
  if (loadUsers().length > 0) return false;
  const username = process.env.ADMIN_USER;
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) {
    console.warn("[AUTH] No hay usuarios. Define ADMIN_USER y ADMIN_PASSWORD en .env o ejecuta: npm run create-user");
    return false;
  }
  upsertUser({
    username,
    email: process.env.ADMIN_EMAIL || "",
    name: process.env.ADMIN_NAME || username,
    password
  });
  console.log(`[AUTH] Usuario inicial "${username}" creado en users.json`);
  return true;
}

module.exports = { authenticate, upsertUser, seedAdminFromEnv, loadUsers };
