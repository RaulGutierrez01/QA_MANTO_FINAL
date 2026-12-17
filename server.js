
require("dotenv").config();

const path = require("path");
const express = require("express");
const helmet = require("helmet");
const multer = require("multer");
const { rateLimit } = require("express-rate-limit");
const session = require("express-session");
const crypto = require("crypto");

const { compareAndUpdate } = require("./proveedor-service");
const { getEARecords } = require("./databricks-service");
const { authenticate, seedAdminFromEnv } = require("./auth-service");

// Crear aplicación
const app = express();
const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;

// Configuración general
app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "https://cdn.jsdelivr.net", "https://fonts.googleapis.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"]
    }
  }
}));

app.use(express.json({ limit: "1mb" }));

// Aplicar limitación de solicitudes una sola vez
app.use("/api/", rateLimit({
  windowMs: 60 * 1000,
  limit: 90,
  standardHeaders: "draft-8",
  legacyHeaders: false
}));

// ======================================
// AUTENTICACIÓN (sesión con cookie)
// ======================================

seedAdminFromEnv();

const IS_PROD = process.env.NODE_ENV === "production";
const SESSION_SECRET =
  process.env.AUTH_SECRET || crypto.randomBytes(32).toString("hex");

if (!process.env.AUTH_SECRET) {
  console.warn("[AUTH] AUTH_SECRET no definido: se usa un secreto temporal (las sesiones se pierden al reiniciar).");
}

app.use(session({
  name: "qa_manto.sid",
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: IS_PROD ? "auto" : false,
    maxAge: 8 * 60 * 60 * 1000
  }
}));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, error: "Demasiados intentos. Intenta de nuevo en unos minutos." }
});

function requireAuth(req, res, next) {
  if (req.session?.user) return next();
  res.status(401).json({ success: false, error: "Sesión no iniciada." });
}

app.post("/api/auth/login", loginLimiter, async (req, res) => {
  const { identifier, password } = req.body || {};

  if (!identifier || !password) {
    return res.status(400).json({
      success: false,
      error: "Completa usuario/email y contraseña."
    });
  }

  let user;
  try {
    user = await authenticate(identifier, password);
  } catch (err) {
    console.error("[AUTH LOGIN]", err.message);
    return res.status(503).json({
      success: false,
      error: "No fue posible verificar el usuario en este momento. Intenta de nuevo."
    });
  }

  if (!user) {
    return res.status(401).json({
      success: false,
      error: "Usuario o contraseña incorrectos."
    });
  }

  // Regenerar la sesión al iniciar sesión (evita fijación de sesión)
  req.session.regenerate(err => {
    if (err) {
      console.error("[AUTH LOGIN]", err);
      return res.status(500).json({ success: false, error: "No fue posible iniciar sesión." });
    }
    req.session.user = user;
    res.json({ success: true, user });
  });
});

app.get("/api/auth/me", (req, res) => {
  if (!req.session?.user) {
    return res.status(401).json({ success: false, error: "Sesión no iniciada." });
  }
  res.json({ success: true, user: req.session.user });
});

app.post("/api/auth/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("qa_manto.sid");
    res.json({ success: true });
  });
});

// Todo lo demás bajo /api requiere sesión iniciada
app.use("/api/", (req, res, next) => {
  if (req.path.startsWith("/auth/")) return next();
  requireAuth(req, res, next);
});

 
// ======================================
// DATABRICKS - MONITOREO EA
// ======================================

// Comprobar conexión con Databricks

app.get("/api/databricks/status", async (req, res) => {
  try {
    const rows = await getEARecords();

    res.json({
      connected: true,
      table: "qa_manto.monitoreo_ea.ea_records",
      records: rows.length
    });

  } catch (error) {
    console.error("========== ERROR DATABRICKS ==========");
    console.error("Nombre:", error.name);
    console.error("Mensaje:", error.message);
    console.error("Código:", error.code);
    console.error("Detalle:", error);
    console.error("======================================");

    res.status(500).json({
      connected: false,
      error: "No fue posible conectar con Databricks. Revisa los registros del servidor."
    });
  }
});


// Obtener registros de Monitoreo EA
app.get("/api/monitoreo-ea", async (req, res) => {
  try {
    const rows = await getEARecords();

    res.json({
      success: true,
      count: rows.length,
      rows
    });

  } catch (error) {
    console.error("[DATABRICKS EA]", error);

    res.status(500).json({
      success: false,
      error: "No fue posible consultar los registros de Monitoreo EA."
    });
  }
});

// ======================================
// MÓDULO PROVEEDOR
// ======================================

const EXCEL_ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 2
  },
  fileFilter: (req, file, cb) => {
    if (!/\.xlsx$/i.test(file.originalname || "")) {
      const err = new Error("Solo se aceptan archivos Excel (.xlsx).");
      err.status = 400;
      return cb(err);
    }

    cb(null, true);
  }
});

function isXlsxBuffer(buf) {
  return Buffer.isBuffer(buf) &&
    buf.length > 4 &&
    EXCEL_ZIP_MAGIC.every((b, i) => buf[i] === b);
}

app.post(
  "/api/proveedor/comparar",
  upload.fields([
    { name: "template", maxCount: 1 },
    { name: "acaloven", maxCount: 1 }
  ]),
  async (req, res, next) => {
    try {
      const template = req.files?.template?.[0];
      const acaloven = req.files?.acaloven?.[0];

      if (!template) {
        return res.status(400).json({
          error: "Adjunte el archivo de plantilla (CASE REGISTER 1A + COPA USAGE)."
        });
      }

      if (!acaloven) {
        return res.status(400).json({
          error: "Adjunte el archivo descargable (ACALOVEN)."
        });
      }

      if (!isXlsxBuffer(template.buffer)) {
        return res.status(400).json({
          error: "El archivo de plantilla no es un Excel (.xlsx) válido."
        });
      }

      if (!isXlsxBuffer(acaloven.buffer)) {
        return res.status(400).json({
          error: "El archivo ACALOVEN no es un Excel (.xlsx) válido."
        });
      }

      const { buffer, report } = await compareAndUpdate(
        template.buffer,
        acaloven.buffer
      );

      res.json({
        ...report,
        fileName: "CASE_REGISTER_1A_ACTUALIZADO.xlsx",
        fileBase64: buffer.toString("base64")
      });

    } catch (error) {
      if (!error.status) error.status = 422;
      next(error);
    }
  }
);

// ======================================
// ARCHIVOS ESTÁTICOS
// ======================================

app.use("/src", express.static(path.join(ROOT, "src")));
app.use("/data", express.static(path.join(ROOT, "data")));

// Rutas /api inexistentes: siempre JSON (nunca HTML)
app.use("/api/", (req, res) => {
  res.status(404).json({ success: false, error: "Ruta de API no encontrada." });
});

// Página principal
app.get(/.*/, (req, res) => {

  res.sendFile(path.join(ROOT, "index.html"));
});

// ======================================
// MANEJO DE ERRORES
// ======================================

app.use((error, req, res, next) => {
  console.error("[QA MANTO]", error);

  const status = Number(
    error.status ||
    (error.name === "MulterError" ? 400 : 500)
  );

  res.status(status).json({
    error: error.message || "Ocurrió un error interno."
  });
});

// ======================================
// INICIAR SERVIDOR
// ======================================

app.listen(PORT, "0.0.0.0", () => {
  console.log(`QA MANTO escuchando en el puerto ${PORT}`);
});
