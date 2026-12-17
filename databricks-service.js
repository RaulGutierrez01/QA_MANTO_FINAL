
require("dotenv").config();

const { DBSQLClient } = require("@databricks/sql");

async function getEARecords() {
  const token = process.env.DATABRICKS_TOKEN;
  const host = process.env.DATABRICKS_HOST;
  const path = process.env.DATABRICKS_HTTP_PATH;

  if (!token || !host || !path) {
    throw new Error("Faltan variables de conexión en .env");
  }

  const client = new DBSQLClient();
  let session;
  let operation;

  try {
    console.log("[DATABRICKS] Iniciando conexión...");

    await client.connect({
      token: token.trim(),
      host: host.trim(),
      path: path.trim()
    });

    console.log("[DATABRICKS] Conexión establecida.");

    session = await client.openSession();

    operation = await session.executeStatement(
      "SELECT * FROM qa_manto.monitoreo_ea.ea_records",
      { runAsync: true }
    );

    const rows = await operation.fetchAll();

    console.log("[DATABRICKS] Registros:", rows.length);

    return rows;

  } catch (error) {
    console.error("[DATABRICKS ERROR]", error.message);
    throw error;

  } finally {
    if (operation) await operation.close();
    if (session) await session.close();
    await client.close();
  }
}


// ======================================
// USUARIOS (qa_manto.seguridad.app_users)
// ======================================

const USERS_TABLE = process.env.USERS_TABLE || "qa_manto.seguridad.app_users";

if (!/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+){0,2}$/.test(USERS_TABLE)) {
  throw new Error("USERS_TABLE tiene un formato inválido.");
}

async function runQuery(sql, namedParameters) {
  const token = process.env.DATABRICKS_TOKEN;
  const host = process.env.DATABRICKS_HOST;
  const path = process.env.DATABRICKS_HTTP_PATH;

  if (!token || !host || !path) {
    throw new Error("Faltan variables de conexión en .env");
  }

  const client = new DBSQLClient();
  let session;
  let operation;

  try {
    await client.connect({
      token: token.trim(),
      host: host.trim(),
      path: path.trim()
    });

    session = await client.openSession();
    operation = await session.executeStatement(sql, {
      runAsync: true,
      namedParameters
    });

    return await operation.fetchAll();

  } finally {
    if (operation) await operation.close();
    if (session) await session.close();
    await client.close();
  }
}

// Busca un usuario por username o email (consulta parametrizada)
async function findUserByIdentifier(identifier) {
  const rows = await runQuery(
    `SELECT user_id, username, email, password_hash, full_name, role, is_active
       FROM ${USERS_TABLE}
      WHERE lower(username) = lower(:id) OR lower(email) = lower(:id)
      LIMIT 1`,
    { id: String(identifier) }
  );
  return rows[0] || null;
}

async function updateLastLogin(userId) {
  await runQuery(
    `UPDATE ${USERS_TABLE}
        SET last_login = CURRENT_TIMESTAMP()
      WHERE user_id = :uid`,
    { uid: String(userId) }
  );
}

// Reemplaza la contraseña guardada (usado para migrar texto plano -> hash)
async function updatePasswordHash(userId, passwordHash) {
  await runQuery(
    `UPDATE ${USERS_TABLE}
        SET password_hash = :ph, updated_at = CURRENT_TIMESTAMP()
      WHERE user_id = :uid`,
    { ph: String(passwordHash), uid: String(userId) }
  );
}

module.exports = {
  getEARecords,
  findUserByIdentifier,
  updateLastLogin,
  updatePasswordHash
};
