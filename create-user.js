"use strict";
// Uso: npm run create-user -- <usuario> <contraseña> [email] [nombre]
require("dotenv").config();
const { upsertUser } = require("./auth-service");

const [username, password, email, ...nameParts] = process.argv.slice(2);
if (!username || !password) {
  console.error("Uso: npm run create-user -- <usuario> <contraseña> [email] [nombre]");
  process.exit(1);
}
upsertUser({ username, password, email, name: nameParts.join(" ") || username });
console.log(`Usuario "${username}" guardado en users.json`);
