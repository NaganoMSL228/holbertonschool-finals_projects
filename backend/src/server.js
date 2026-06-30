const path = require("path");
require("dotenv").config();
const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const Datastore = require("nedb-promises");
const multer = require("multer");
const { Pool } = require("pg");
const { google } = require("googleapis");

const app = express();
const PORT = process.env.PORT || 3000;
app.disable("x-powered-by");

const dbFolder = path.join(__dirname, "..", "..", "database", "local");
const uploadsFolder = path.join(__dirname, "..", "..", "uploads");
fs.mkdirSync(dbFolder, { recursive: true });
fs.mkdirSync(uploadsFolder, { recursive: true });
const pgPool = new Pool({
  host: process.env.PGHOST || "127.0.0.1",
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || "postgres",
  password: process.env.PGPASSWORD || "postgres",
  database: process.env.PGDATABASE || "job_rdv_v3",
});
let v3Ready = false;
let v3InitPromise = null;

async function ensureV3Ready() {
  if (v3Ready) {
    return true;
  }

  if (!v3InitPromise) {
    v3InitPromise = initV3Database()
      .then(() => {
        v3Ready = true;
        console.log("V3 PostgreSQL prêt.");
        return true;
      })
      .catch((error) => {
        v3Ready = false;
        console.warn("V3 PostgreSQL indisponible, V1/V2 restent accessibles.", error.message);
        return false;
      })
      .finally(() => {
        v3InitPromise = null;
      });
  }

  return v3InitPromise;
}

const googleOauthStates = new Map();
const GOOGLE_CALENDAR_SCOPES = ["https://www.googleapis.com/auth/calendar.events"];

const jobsDb = Datastore.create({
  filename: path.join(dbFolder, "jobs.db"),
  autoload: true,
});
const appointmentsDb = Datastore.create({
  filename: path.join(dbFolder, "appointments.db"),
  autoload: true,
});
const slotsDb = Datastore.create({
  filename: path.join(dbFolder, "slots.db"),
  autoload: true,
});
const usersDb = Datastore.create({
  filename: path.join(dbFolder, "users.db"),
  autoload: true,
});
const sessionsDb = Datastore.create({
  filename: path.join(dbFolder, "sessions.db"),
  autoload: true,
});

const allowedCorsOrigins = String(process.env.CORS_ORIGIN || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (req.secure || req.headers["x-forwarded-proto"] === "https") {
    res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  }
  next();
});

app.use(cors({
  origin: allowedCorsOrigins.length > 0 ? allowedCorsOrigins : false,
  methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,
}));
app.use(express.json({ limit: "1mb" }));

const requestBuckets = new Map();

function createRateLimit({ windowMs, max, keyPrefix }) {
  return (req, res, next) => {
    const now = Date.now();
    const key = `${keyPrefix}:${req.ip || req.socket.remoteAddress || "unknown"}`;
    const bucket = requestBuckets.get(key) || { count: 0, resetAt: now + windowMs };

    if (now > bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = now + windowMs;
    }

    bucket.count += 1;
    requestBuckets.set(key, bucket);

    if (bucket.count > max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({ error: "Trop de requêtes, réessaie plus tard." });
    }

    next();
  };
}

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of requestBuckets.entries()) {
    if (bucket.resetAt <= now) {
      requestBuckets.delete(key);
    }
  }
}, 60 * 1000).unref();

const apiRateLimit = createRateLimit({ windowMs: 15 * 60 * 1000, max: 300, keyPrefix: "api" });
const authRateLimit = createRateLimit({ windowMs: 15 * 60 * 1000, max: 20, keyPrefix: "auth" });
const uploadRateLimit = createRateLimit({ windowMs: 60 * 60 * 1000, max: 10, keyPrefix: "upload" });

app.use((req, res, next) => {
  if (!req.path.startsWith("/api/")) {
    return next();
  }

  if (req.path.startsWith("/api/auth") || req.path.startsWith("/api/v3/auth")) {
    return authRateLimit(req, res, next);
  }

  if (req.path === "/api/v3/cv/upload") {
    return uploadRateLimit(req, res, next);
  }

  return apiRateLimit(req, res, next);
});

const unifiedAppPath = path.join(__dirname, "..", "..", "frontend", "pages", "v4.html");
const redirectToUnifiedApp = (_req, res) => res.redirect(302, "/");

app.get("/", (_req, res) => {
  res.sendFile(unifiedAppPath);
});
app.get("/index.html", redirectToUnifiedApp);
app.get("/index-enhanced.html", redirectToUnifiedApp);
app.get("/v2.html", redirectToUnifiedApp);
app.get("/v3.html", redirectToUnifiedApp);

app.use(express.static(path.join(__dirname, "..", "..", "frontend", "pages"), { index: false }));
app.use(express.static(path.join(__dirname, "../..", "frontend/styles"), { index: false }));
app.use(express.static(path.join(__dirname, "../..", "frontend/scripts"), { index: false }));
app.use("/uploads", express.static(uploadsFolder));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsFolder),
    filename: (_req, file, cb) => {
      const extension = path.extname(file.originalname) || ".pdf";
      cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${extension}`);
    },
  }),
  fileFilter: (_req, file, cb) => {
    const extension = path.extname(file.originalname || "").toLowerCase();
    const allowedExtensions = new Set([".pdf", ".doc", ".docx"]);
    const allowedMimeTypes = new Set([
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ]);

    if (!allowedExtensions.has(extension) || !allowedMimeTypes.has(file.mimetype)) {
      return cb(new Error("Format de fichier non autorisé."));
    }

    return cb(null, true);
  },
  limits: { fileSize: 5 * 1024 * 1024 },
});

const defaultJobs = [
  // Tech & Développement
  { title: "Développeur Frontend React", company: "Nova Digital", location: "Paris", contract: "CDI", salary: "38k - 48k EUR" },
  { title: "Développeur Backend Node.js", company: "TechCore", location: "Lyon", contract: "CDI", salary: "42k - 52k EUR" },
  { title: "Full Stack Developer", company: "CloudBase", location: "Remote", contract: "CDI", salary: "45k - 55k EUR" },
  { title: "Senior React Developer", company: "PixelWorks", location: "Paris", contract: "CDI", salary: "50k - 65k EUR" },
  { title: "Python Developer", company: "DataViz", location: "Toulouse", contract: "CDI", salary: "40k - 50k EUR" },
  { title: "DevOps Engineer", company: "CloudOps", location: "Remote", contract: "CDI", salary: "48k - 60k EUR" },
  { title: "Mobile Developer iOS", company: "AppCore", location: "Paris", contract: "CDI", salary: "42k - 52k EUR" },
  { title: "Mobile Developer Android", company: "AppCore", location: "Remote", contract: "CDI", salary: "41k - 51k EUR" },
  { title: "Software Architect", company: "TechConsult", location: "Paris", contract: "CDI", salary: "60k - 75k EUR" },
  { title: "Web Developer PHP", company: "WebPro", location: "Bordeaux", contract: "CDI", salary: "35k - 45k EUR" },
  
  // Data & IA
  { title: "Data Analyst Junior", company: "InsightPro", location: "Remote", contract: "CDI", salary: "34k - 42k EUR" },
  { title: "Senior Data Scientist", company: "AILab", location: "Paris", contract: "CDI", salary: "55k - 70k EUR" },
  { title: "Machine Learning Engineer", company: "DeepAI", location: "Remote", contract: "CDI", salary: "50k - 65k EUR" },
  { title: "Data Engineer", company: "BigData Inc", location: "Lyon", contract: "CDI", salary: "46k - 56k EUR" },
  { title: "BI Analyst", company: "BusinessIQ", location: "Paris", contract: "CDI", salary: "40k - 50k EUR" },
  { title: "Analytics Specialist", company: "DataStudio", location: "Nantes", contract: "CDI", salary: "36k - 45k EUR" },
  
  // Design & UX
  { title: "UI/UX Designer", company: "CreativeStudio", location: "Paris", contract: "CDI", salary: "35k - 45k EUR" },
  { title: "Graphic Designer", company: "BrandDesign", location: "Remote", contract: "CDI", salary: "30k - 40k EUR" },
  { title: "Senior UX Designer", company: "UserCentric", location: "Paris", contract: "CDI", salary: "45k - 58k EUR" },
  { title: "Web Designer", company: "DigitalArt", location: "Lyon", contract: "CDI", salary: "32k - 42k EUR" },
  
  // Marketing & Ventes
  { title: "Responsable Marketing", company: "BlueMarket", location: "Marseille", contract: "CDI", salary: "38k - 48k EUR" },
  { title: "Marketing Manager", company: "GrowthCo", location: "Paris", contract: "CDI", salary: "40k - 52k EUR" },
  { title: "Community Manager", company: "SocialBuzz", location: "Remote", contract: "CDI", salary: "28k - 36k EUR" },
  { title: "Brand Manager", company: "LuxeBrand", location: "Paris", contract: "CDI", salary: "42k - 54k EUR" },
  { title: "Digital Marketing Specialist", company: "OnlineGrowth", location: "Remote", contract: "CDI", salary: "32k - 42k EUR" },
  { title: "SEO Specialist", company: "SearchPro", location: "Toulouse", contract: "CDI", salary: "30k - 40k EUR" },
  { title: "Content Manager", company: "ContentCraft", location: "Remote", contract: "CDI", salary: "29k - 38k EUR" },
  { title: "Account Manager", company: "SalesForce", location: "Paris", contract: "CDI", salary: "35k - 48k EUR" },
  
  // Support & Administration
  { title: "Technicien Support IT", company: "HelpNet", location: "Lyon", contract: "CDD", salary: "26k - 32k EUR" },
  { title: "IT Support Specialist", company: "ITHelp", location: "Nantes", contract: "CDI", salary: "28k - 35k EUR" },
  { title: "System Administrator", company: "InfraTech", location: "Paris", contract: "CDI", salary: "38k - 48k EUR" },
  { title: "Help Desk Manager", company: "TechSupport", location: "Paris", contract: "CDI", salary: "36k - 46k EUR" },
  { title: "Administrative Assistant", company: "AdminPro", location: "Bordeaux", contract: "CDI", salary: "24k - 30k EUR" },
  { title: "Receptionist", company: "HRConsult", location: "Paris", contract: "CDI", salary: "22k - 28k EUR" },
  
  // RH & Recrutement
  { title: "Responsable RH", company: "HRManagement", location: "Paris", contract: "CDI", salary: "40k - 52k EUR" },
  { title: "Chargé de Recrutement", company: "TalentHunt", location: "Remote", contract: "CDI", salary: "30k - 40k EUR" },
  { title: "HR Business Partner", company: "PeopleCo", location: "Paris", contract: "CDI", salary: "42k - 54k EUR" },
  { title: "Gestionnaire Paie", company: "PayrollPro", location: "Nantes", contract: "CDI", salary: "28k - 36k EUR" },
  
  // Finance & Comptabilité
  { title: "Comptable", company: "Accounting360", location: "Bordeaux", contract: "CDI", salary: "32k - 42k EUR" },
  { title: "Senior Accountant", company: "FinanceCore", location: "Paris", contract: "CDI", salary: "40k - 52k EUR" },
  { title: "Financial Analyst", company: "FinanceDesk", location: "Remote", contract: "CDI", salary: "38k - 48k EUR" },
  { title: "Controller Financier", company: "FinanceCtrl", location: "Paris", contract: "CDI", salary: "45k - 58k EUR" },
  { title: "Trésorier", company: "TreasuryPro", location: "Paris", contract: "CDI", salary: "42k - 54k EUR" },
  
  // Ventes & Commercial
  { title: "Commercial B2B", company: "SalesPro", location: "Paris", contract: "CDI", salary: "30k - 45k EUR" },
  { title: "Business Development Manager", company: "GrowthEngine", location: "Remote", contract: "CDI", salary: "45k - 60k EUR" },
  { title: "Sales Director", company: "SalesLeadership", location: "Paris", contract: "CDI", salary: "55k - 75k EUR" },
  { title: "Account Executive", company: "EnterpriseSales", location: "Paris", contract: "CDI", salary: "40k - 55k EUR" },
  
  // Logistique & Transport
  { title: "Responsable Logistique", company: "LogisticPro", location: "Lyon", contract: "CDI", salary: "38k - 48k EUR" },
  { title: "Chef de Projet Logistique", company: "SupplyChain", location: "Nantes", contract: "CDI", salary: "40k - 52k EUR" },
  { title: "Chauffeur Livreur", company: "DeliveryPlus", location: "Marseille", contract: "CDD", salary: "1800 - 2200 EUR/mois" },
  
  // Qualité & Projet
  { title: "Chef de Projet", company: "ProjectLeads", location: "Paris", contract: "CDI", salary: "42k - 54k EUR" },
  { title: "Quality Assurance Manager", company: "QualityFirst", location: "Remote", contract: "CDI", salary: "40k - 50k EUR" },
  { title: "SCRUM Master", company: "AgilePro", location: "Remote", contract: "CDI", salary: "42k - 54k EUR" },
  { title: "Product Manager", company: "ProductLeads", location: "Paris", contract: "CDI", salary: "50k - 65k EUR" },
  
  // Conseil & Stratégie
  { title: "Business Consultant", company: "ConsultPro", location: "Paris", contract: "CDI", salary: "45k - 60k EUR" },
  { title: "Strategy Director", company: "StrategyCo", location: "Paris", contract: "CDI", salary: "60k - 80k EUR" },
  { title: "Management Consultant", company: "McKinsey-like", location: "Remote", contract: "CDI", salary: "50k - 70k EUR" },
  
  // Ressources & Spécialisé
  { title: "Responsable Marketing", company: "BlueMarket", location: "Marseille", contract: "Freelance", salary: "450 EUR / jour" },
  { title: "Consultant Freelance IT", company: "TechFreelance", location: "Remote", contract: "Freelance", salary: "500 EUR / jour" },
  { title: "Chef de Projet Web", company: "WebProject", location: "Remote", contract: "Freelance", salary: "550 EUR / jour" },
  { title: "Consultant UX/UI", company: "DesignConsult", location: "Remote", contract: "Freelance", salary: "600 EUR / jour" },
  { title: "Copywriter", company: "ContentAgency", location: "Remote", contract: "Freelance", salary: "400 EUR / jour" },
  { title: "SEO Consultant", company: "SEOExpert", location: "Remote", contract: "Freelance", salary: "450 EUR / jour" },
];

const defaultSlots = [
  { dateTime: "2026-04-24T09:00", advisor: "Sophie Martin", booked: false },
  { dateTime: "2026-04-24T11:30", advisor: "Karim Bensaid", booked: false },
  { dateTime: "2026-04-25T14:00", advisor: "Sophie Martin", booked: false },
  { dateTime: "2026-04-25T16:15", advisor: "Nora Diallo", booked: false },
];

async function seedData() {
  const jobsCount = await jobsDb.count({});
  if (jobsCount === 0) {
    await jobsDb.insert(defaultJobs);
  }

  const slotsCount = await slotsDb.count({});
  if (slotsCount === 0) {
    await slotsDb.insert(defaultSlots);
  }
}

async function initV3Database() {
  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS v3_users (
      id SERIAL PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS v3_sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES v3_users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS v3_jobs (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      company TEXT NOT NULL,
      location TEXT NOT NULL,
      contract TEXT NOT NULL,
      salary_min INTEGER NOT NULL,
      salary_max INTEGER NOT NULL,
      remote BOOLEAN NOT NULL DEFAULT FALSE
    );

    CREATE TABLE IF NOT EXISTS v3_slots (
      id SERIAL PRIMARY KEY,
      date_time TIMESTAMPTZ NOT NULL,
      advisor TEXT NOT NULL,
      booked BOOLEAN NOT NULL DEFAULT FALSE
    );

    CREATE TABLE IF NOT EXISTS v3_appointments (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES v3_users(id) ON DELETE CASCADE,
      date_time TIMESTAMPTZ NOT NULL,
      purpose TEXT NOT NULL,
      advisor TEXT,
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'prévu',
      source TEXT NOT NULL,
      google_event_id TEXT,
      google_event_link TEXT,
      synced_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS v3_cvs (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES v3_users(id) ON DELETE CASCADE,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS v3_google_calendar_tokens (
      user_id INTEGER PRIMARY KEY REFERENCES v3_users(id) ON DELETE CASCADE,
      refresh_token TEXT,
      access_token TEXT,
      expiry_date BIGINT,
      scope TEXT,
      updated_at TIMESTAMPTZ NOT NULL
    );
  `);

  await pgPool.query("ALTER TABLE v3_appointments ADD COLUMN IF NOT EXISTS google_event_id TEXT");
  await pgPool.query("ALTER TABLE v3_appointments ADD COLUMN IF NOT EXISTS google_event_link TEXT");
  await pgPool.query("ALTER TABLE v3_appointments ADD COLUMN IF NOT EXISTS synced_at TIMESTAMPTZ");

  const jobsCount = (await pgPool.query("SELECT COUNT(*)::int AS total FROM v3_jobs")).rows[0].total;
  if (jobsCount === 0) {
    const jobs = [
      { title: "Développeur Full Stack", company: "PixelForge", location: "Paris", contract: "CDI", salaryMin: 38000, salaryMax: 50000, remote: true },
      { title: "Chef de Projet IT", company: "FlowOps", location: "Lille", contract: "CDI", salaryMin: 42000, salaryMax: 56000, remote: false },
      { title: "Data Engineer", company: "CloudNova", location: "Remote", contract: "Freelance", salaryMin: 450, salaryMax: 650, remote: true },
      { title: "Technicien Réseaux", company: "InfraLink", location: "Nantes", contract: "CDD", salaryMin: 27000, salaryMax: 34000, remote: false },
      { title: "UX Designer", company: "Studio Orbit", location: "Bordeaux", contract: "CDI", salaryMin: 36000, salaryMax: 47000, remote: true },
    ];
    for (const job of jobs) {
      await pgPool.query(
        "INSERT INTO v3_jobs (title, company, location, contract, salary_min, salary_max, remote) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [job.title, job.company, job.location, job.contract, job.salaryMin, job.salaryMax, job.remote]
      );
    }
  }

  const slotsCount = (await pgPool.query("SELECT COUNT(*)::int AS total FROM v3_slots")).rows[0].total;
  if (slotsCount === 0) {
    const seedSlots = [
      ["2026-05-02T09:00:00Z", "Sophie Martin"],
      ["2026-05-02T11:00:00Z", "Karim Bensaid"],
      ["2026-05-03T14:00:00Z", "Nora Diallo"],
      ["2026-05-04T16:30:00Z", "Jean Perrin"],
    ];
    for (const slot of seedSlots) {
      await pgPool.query("INSERT INTO v3_slots (date_time, advisor, booked) VALUES ($1, $2, false)", slot);
    }
  }
}

const PASSWORD_ITERATIONS = 120000;

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.pbkdf2Sync(String(password), salt, PASSWORD_ITERATIONS, 64, "sha512").toString("hex");
  return `pbkdf2$${PASSWORD_ITERATIONS}$${salt}$${hash}`;
}

function verifyPassword(password, storedHash) {
  const value = String(storedHash || "");
  if (value.startsWith("pbkdf2$")) {
    const [, iterationsText, salt, expectedHash] = value.split("$");
    const iterations = Number(iterationsText || PASSWORD_ITERATIONS);
    const actualHash = crypto.pbkdf2Sync(String(password), salt, iterations, 64, "sha512").toString("hex");
    if (!expectedHash || expectedHash.length !== actualHash.length) {
      return false;
    }
    return crypto.timingSafeEqual(Buffer.from(actualHash, "hex"), Buffer.from(expectedHash, "hex"));
  }

  return crypto.createHash("sha256").update(String(password)).digest("hex") === value;
}

function passwordNeedsUpgrade(storedHash) {
  return !String(storedHash || "").startsWith("pbkdf2$");
}

function buildAuthToken() {
  return crypto.randomBytes(24).toString("hex");
}

function isGoogleCalendarConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function getGoogleOAuthClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || "http://localhost:" + PORT + "/api/v3/google/callback";
  if (!clientId || !clientSecret) {
    throw new Error("Configuration Google OAuth incomplète.");
  }
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

async function getGoogleClientForUser(userId) {
  const tokenResult = await pgPool.query(
    "SELECT refresh_token, access_token, expiry_date FROM v3_google_calendar_tokens WHERE user_id = $1",
    [userId]
  );
  const tokenRow = tokenResult.rows[0];
  if (!tokenRow) {
    return null;
  }

  const oauthClient = getGoogleOAuthClient();
  oauthClient.setCredentials({
    refresh_token: tokenRow.refresh_token || undefined,
    access_token: tokenRow.access_token || undefined,
    expiry_date: tokenRow.expiry_date ? Number(tokenRow.expiry_date) : undefined,
  });

  return oauthClient;
}

async function requireAuth(req, res, next) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) {
    return res.status(401).json({ error: "Authentification requise." });
  }

  const session = await sessionsDb.findOne({ token });
  if (!session) {
    return res.status(401).json({ error: "Session invalide." });
  }

  const user = await usersDb.findOne({ _id: session.userId });
  if (!user) {
    return res.status(401).json({ error: "Utilisateur introuvable." });
  }

  req.authUser = user;
  return next();
}

app.get("/api/jobs", async (req, res) => {
  const query = (req.query.query || "").trim().toLowerCase();
  const location = (req.query.location || "").trim().toLowerCase();
  const contract = (req.query.contract || "").trim().toLowerCase();

  const jobs = await jobsDb.find({});
  const filtered = jobs.filter((job) => {
    const searchable = `${job.title} ${job.company}`.toLowerCase();
    const byQuery = !query || searchable.includes(query);
    const byLocation = !location || job.location.toLowerCase().includes(location);
    const byContract = !contract || job.contract.toLowerCase().includes(contract);
    return byQuery && byLocation && byContract;
  });

  res.json(filtered);
});

app.post("/api/auth/register", async (req, res) => {
  const { fullName, email, password } = req.body;
  if (!fullName || !email || !password) {
    return res.status(400).json({ error: "Les champs fullName, email et password sont obligatoires." });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  if (!normalizedEmail.includes("@") || String(password).length < 6) {
    return res.status(400).json({ error: "Email invalide ou mot de passe trop court (min 6)." });
  }

  const existing = await usersDb.findOne({ email: normalizedEmail });
  if (existing) {
    return res.status(409).json({ error: "Ce compte existe déjà." });
  }

  const user = await usersDb.insert({
    fullName: String(fullName).trim(),
    email: normalizedEmail,
    passwordHash: hashPassword(String(password)),
    createdAt: new Date().toISOString(),
  });

  const token = buildAuthToken();
  await sessionsDb.insert({
    token,
    userId: user._id,
    createdAt: new Date().toISOString(),
  });

  return res.status(201).json({
    token,
    user: { id: user._id, fullName: user.fullName, email: user.email },
  });
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: "Les champs email et password sont obligatoires." });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const user = await usersDb.findOne({ email: normalizedEmail });
  if (!user || !verifyPassword(String(password), user.passwordHash)) {
    return res.status(401).json({ error: "Identifiants invalides." });
  }

  if (passwordNeedsUpgrade(user.passwordHash)) {
    await usersDb.update({ _id: user._id }, { $set: { passwordHash: hashPassword(String(password)) } });
  }

  const token = buildAuthToken();
  await sessionsDb.insert({
    token,
    userId: user._id,
    createdAt: new Date().toISOString(),
  });

  return res.json({
    token,
    user: { id: user._id, fullName: user.fullName, email: user.email },
  });
});

app.get("/api/auth/me", requireAuth, async (req, res) => {
  return res.json({
    user: {
      id: req.authUser._id,
      fullName: req.authUser.fullName,
      email: req.authUser.email,
    },
  });
});

app.post("/api/auth/logout", requireAuth, async (req, res) => {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  await sessionsDb.remove({ token }, {});
  return res.json({ message: "Déconnecté." });
});

app.get("/api/appointments", async (_req, res) => {
  const appointments = await appointmentsDb.find({}).sort({ dateTime: 1 });
  res.json(appointments);
});

app.post("/api/appointments", async (req, res) => {
  const { name, dateTime, purpose } = req.body;
  if (!name || !dateTime || !purpose) {
    return res.status(400).json({ error: "Les champs name, dateTime et purpose sont obligatoires." });
  }

  const appointment = await appointmentsDb.insert({
    name,
    dateTime,
    purpose,
    notes: "",
    status: "prévu",
    source: "manuel",
    createdAt: new Date().toISOString(),
  });

  return res.status(201).json(appointment);
});

app.patch("/api/appointments/:id", async (req, res) => {
  const { id } = req.params;
  const { notes, status } = req.body;
  const update = {};

  if (typeof notes === "string") {
    update.notes = notes;
  }
  if (typeof status === "string") {
    update.status = status;
  }

  if (Object.keys(update).length === 0) {
    return res.status(400).json({ error: "Aucune modification valide." });
  }

  // Get the appointment first
  const appointment = await appointmentsDb.findOne({ _id: id });
  if (!appointment) {
    return res.status(404).json({ error: "Rendez-vous introuvable." });
  }

  // If status is being changed to "annulé", free up the slot
  if (update.status === "annulé" && appointment.status !== "annulé") {
    if (appointment.slotId) {
      await slotsDb.update({ _id: appointment.slotId }, { $set: { booked: false } });
    } else {
      const slot = await slotsDb.findOne({
        dateTime: appointment.dateTime,
        advisor: appointment.advisor
      });
      if (slot) {
        await slotsDb.update({ _id: slot._id }, { $set: { booked: false } });
      }
    }
  }

  await appointmentsDb.update({ _id: id }, { $set: update });
  const updated = await appointmentsDb.findOne({ _id: id });
  return res.json(updated);
});

app.get("/api/slots", async (_req, res) => {
  const slots = await slotsDb.find({}).sort({ dateTime: 1 });
  res.json(slots);
});

app.post("/api/slots/:id/book", async (req, res) => {
  const { id } = req.params;
  const { name, purpose } = req.body;
  if (!name || !purpose) {
    return res.status(400).json({ error: "Les champs name et purpose sont obligatoires." });
  }

  const slot = await slotsDb.findOne({ _id: id });
  if (!slot) {
    return res.status(404).json({ error: "Créneau introuvable." });
  }
  if (slot.booked) {
    return res.status(409).json({ error: "Ce créneau est déjà réservé." });
  }

  await slotsDb.update({ _id: id }, { $set: { booked: true } });
  const appointment = await appointmentsDb.insert({ slotId: id, slotId: id,
    name,
    dateTime: slot.dateTime,
    purpose,
    advisor: slot.advisor,
    notes: "",
    status: "prévu",
    source: "créneau",
    createdAt: new Date().toISOString(),
  });

  return res.status(201).json(appointment);
});

// Version V2 sécurisée (par utilisateur connecté)
app.get("/api/v2/jobs", requireAuth, async (req, res) => {
  const query = (req.query.query || "").trim().toLowerCase();
  const location = (req.query.location || "").trim().toLowerCase();
  const contract = (req.query.contract || "").trim().toLowerCase();

  const jobs = await jobsDb.find({});
  const filtered = jobs.filter((job) => {
    const searchable = `${job.title} ${job.company}`.toLowerCase();
    const byQuery = !query || searchable.includes(query);
    const byLocation = !location || job.location.toLowerCase().includes(location);
    const byContract = !contract || job.contract.toLowerCase().includes(contract);
    return byQuery && byLocation && byContract;
  });

  return res.json(filtered);
});

app.get("/api/v2/appointments", requireAuth, async (req, res) => {
  const appointments = await appointmentsDb.find({ userId: req.authUser._id }).sort({ dateTime: 1 });
  return res.json(appointments);
});

app.post("/api/v2/appointments", requireAuth, async (req, res) => {
  const { dateTime, purpose } = req.body;
  if (!dateTime || !purpose) {
    return res.status(400).json({ error: "Les champs dateTime et purpose sont obligatoires." });
  }

  const appointment = await appointmentsDb.insert({
    userId: req.authUser._id,
    name: req.authUser.fullName,
    dateTime,
    purpose,
    notes: "",
    status: "prévu",
    source: "manuel",
    createdAt: new Date().toISOString(),
  });

  return res.status(201).json(appointment);
});

app.patch("/api/v2/appointments/:id", requireAuth, async (req, res) => {
  const { id } = req.params;
  const { notes, status } = req.body;
  const appointment = await appointmentsDb.findOne({ _id: id, userId: req.authUser._id });
  if (!appointment) {
    return res.status(404).json({ error: "Rendez-vous introuvable." });
  }

  const update = {};
  if (typeof notes === "string") update.notes = notes;
  if (typeof status === "string") update.status = status;
  if (Object.keys(update).length === 0) {
    return res.status(400).json({ error: "Aucune modification valide." });
  }

  await appointmentsDb.update({ _id: id }, { $set: update });
  const updated = await appointmentsDb.findOne({ _id: id });
  return res.json(updated);
});

app.get("/api/v2/slots", requireAuth, async (_req, res) => {
  const slots = await slotsDb.find({}).sort({ dateTime: 1 });
  return res.json(slots);
});

app.post("/api/v2/slots/:id/book", requireAuth, async (req, res) => {
  const { id } = req.params;
  const { purpose } = req.body;
  if (!purpose) {
    return res.status(400).json({ error: "Le champ purpose est obligatoire." });
  }

  const slot = await slotsDb.findOne({ _id: id });
  if (!slot) {
    return res.status(404).json({ error: "Créneau introuvable." });
  }
  if (slot.booked) {
    return res.status(409).json({ error: "Ce créneau est déjà réservé." });
  }

  await slotsDb.update({ _id: id }, { $set: { booked: true } });
  const appointment = await appointmentsDb.insert({
    userId: req.authUser._id,
    name: req.authUser.fullName,
    dateTime: slot.dateTime,
    purpose,
    advisor: slot.advisor,
    notes: "",
    status: "prévu",
    source: "créneau",
    createdAt: new Date().toISOString(),
  });

  return res.status(201).json(appointment);
});

app.use("/api/v3", async (_req, res, next) => {
  if (await ensureV3Ready()) {
    return next();
  }
  return res.status(503).json({ error: "V3 indisponible: démarre PostgreSQL pour activer la V3." });
});

async function requireAuthV3(req, res, next) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) {
    return res.status(401).json({ error: "Authentification requise." });
  }
  const sessionResult = await pgPool.query("SELECT user_id FROM v3_sessions WHERE token = $1", [token]);
  const session = sessionResult.rows[0];
  if (!session) {
    return res.status(401).json({ error: "Session invalide." });
  }
  const userResult = await pgPool.query("SELECT id, full_name, email FROM v3_users WHERE id = $1", [session.user_id]);
  const user = userResult.rows[0];
  if (!user) {
    return res.status(401).json({ error: "Utilisateur introuvable." });
  }
  req.v3User = user;
  return next();
}

app.post("/api/v3/auth/register", async (req, res) => {
  const { fullName, email, password } = req.body;
  if (!fullName || !email || !password) {
    return res.status(400).json({ error: "Les champs fullName, email et password sont obligatoires." });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  if (!normalizedEmail.includes("@") || String(password).length < 6) {
    return res.status(400).json({ error: "Email invalide ou mot de passe trop court (min 6)." });
  }

  const existing = await pgPool.query("SELECT id FROM v3_users WHERE email = $1", [normalizedEmail]);
  if (existing.rows.length > 0) {
    return res.status(409).json({ error: "Ce compte existe déjà." });
  }

  const createdAt = new Date().toISOString();
  const userResult = await pgPool.query(
    "INSERT INTO v3_users (full_name, email, password_hash, created_at) VALUES ($1, $2, $3, $4) RETURNING id",
    [String(fullName).trim(), normalizedEmail, hashPassword(String(password)), createdAt]
  );

  const userId = userResult.rows[0].id;
  const token = buildAuthToken();
  await pgPool.query("INSERT INTO v3_sessions (token, user_id, created_at) VALUES ($1, $2, $3)", [token, userId, createdAt]);
  return res.status(201).json({
    token,
    user: { id: userId, fullName: String(fullName).trim(), email: normalizedEmail },
  });
});

app.post("/api/v3/auth/login", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: "Les champs email et password sont obligatoires." });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  const userResult = await pgPool.query("SELECT id, full_name, email, password_hash FROM v3_users WHERE email = $1", [normalizedEmail]);
  const user = userResult.rows[0];
  if (!user || !verifyPassword(String(password), user.password_hash)) {
    return res.status(401).json({ error: "Identifiants invalides." });
  }

  if (passwordNeedsUpgrade(user.password_hash)) {
    await pgPool.query("UPDATE v3_users SET password_hash = $1 WHERE id = $2", [hashPassword(String(password)), user.id]);
  }

  const token = buildAuthToken();
  await pgPool.query("INSERT INTO v3_sessions (token, user_id, created_at) VALUES ($1, $2, $3)", [token, user.id, new Date().toISOString()]);
  return res.json({
    token,
    user: { id: user.id, fullName: user.full_name, email: user.email },
  });
});

app.get("/api/v3/auth/me", requireAuthV3, async (req, res) => {
  return res.json({
    user: {
      id: req.v3User.id,
      fullName: req.v3User.full_name,
      email: req.v3User.email,
    },
  });
});

app.post("/api/v3/auth/logout", requireAuthV3, async (req, res) => {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  await pgPool.query("DELETE FROM v3_sessions WHERE token = $1", [token]);
  return res.json({ message: "Déconnecté." });
});

app.get("/api/v3/jobs", requireAuthV3, async (req, res) => {
  const query = String(req.query.query || "").trim().toLowerCase();
  const location = String(req.query.location || "").trim().toLowerCase();
  const contract = String(req.query.contract || "").trim().toLowerCase();
  const salaryMin = Number(req.query.salaryMin || 0);
  const remoteOnly = String(req.query.remoteOnly || "0") === "1";

  const rows = (await pgPool.query("SELECT * FROM v3_jobs ORDER BY id DESC")).rows;
  const filtered = rows.filter((job) => {
    const searchable = `${job.title} ${job.company}`.toLowerCase();
    const byQuery = !query || searchable.includes(query);
    const byLocation = !location || job.location.toLowerCase().includes(location);
    const byContract = !contract || job.contract.toLowerCase() === contract;
    const bySalary = !salaryMin || job.salary_max >= salaryMin;
    const byRemote = !remoteOnly || job.remote === true;
    return byQuery && byLocation && byContract && bySalary && byRemote;
  });
  return res.json(filtered);
});

app.get("/api/v3/slots", requireAuthV3, async (_req, res) => {
  const rows = (
    await pgPool.query("SELECT id, date_time AS \"dateTime\", advisor, booked FROM v3_slots ORDER BY date_time ASC")
  ).rows;
  return res.json(rows);
});

app.post("/api/v3/appointments", requireAuthV3, async (req, res) => {
  const { dateTime, purpose } = req.body;
  if (!dateTime || !purpose) {
    return res.status(400).json({ error: "Les champs dateTime et purpose sont obligatoires." });
  }
  const result = await pgPool.query(
    `
      INSERT INTO v3_appointments (user_id, date_time, purpose, notes, status, source, created_at)
      VALUES ($1, $2, $3, '', 'prévu', 'manuel', $4)
      RETURNING id, date_time AS "dateTime", purpose, notes, status, source, advisor, google_event_link AS "googleEventLink", synced_at AS "syncedAt"
    `,
    [req.v3User.id, dateTime, String(purpose).trim(), new Date().toISOString()]
  );
  return res.status(201).json(result.rows[0]);
});

app.get("/api/v3/appointments", requireAuthV3, async (req, res) => {
  const rows = (
    await pgPool.query(
      "SELECT id, date_time AS \"dateTime\", purpose, notes, status, source, advisor, google_event_link AS \"googleEventLink\", synced_at AS \"syncedAt\" FROM v3_appointments WHERE user_id = $1 ORDER BY date_time ASC",
      [req.v3User.id]
    )
  ).rows;
  return res.json(rows);
});

app.patch("/api/v3/appointments/:id", requireAuthV3, async (req, res) => {
  const id = Number(req.params.id);
  const { notes, status } = req.body;
  const existingResult = await pgPool.query("SELECT id FROM v3_appointments WHERE id = $1 AND user_id = $2", [id, req.v3User.id]);
  if (existingResult.rows.length === 0) {
    return res.status(404).json({ error: "Rendez-vous introuvable." });
  }

  const updateNotes = typeof notes === "string" ? notes : null;
  const updateStatus = typeof status === "string" ? status : null;
  if (updateNotes === null && updateStatus === null) {
    return res.status(400).json({ error: "Aucune modification valide." });
  }

  const updatedResult = await pgPool.query(
    `
      UPDATE v3_appointments
      SET notes = COALESCE($1, notes),
          status = COALESCE($2, status)
      WHERE id = $3 AND user_id = $4
      RETURNING id, date_time AS "dateTime", purpose, notes, status, source, advisor, google_event_link AS "googleEventLink", synced_at AS "syncedAt"
    `,
    [updateNotes, updateStatus, id, req.v3User.id]
  );

  return res.json(updatedResult.rows[0]);
});

app.post("/api/v3/slots/:id/book", requireAuthV3, async (req, res) => {
  const id = Number(req.params.id);
  const { purpose } = req.body;
  if (!purpose) {
    return res.status(400).json({ error: "Le champ purpose est obligatoire." });
  }

  const client = await pgPool.connect();
  try {
    await client.query("BEGIN");
    const slotResult = await client.query("SELECT id, date_time, advisor, booked FROM v3_slots WHERE id = $1 FOR UPDATE", [id]);
    const slot = slotResult.rows[0];
    if (!slot) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Créneau introuvable." });
    }
    if (slot.booked) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Ce créneau est déjà réservé." });
    }

    await client.query("UPDATE v3_slots SET booked = true WHERE id = $1", [id]);
    const appointmentResult = await client.query(
      `
        INSERT INTO v3_appointments (user_id, date_time, purpose, advisor, notes, status, source, created_at)
        VALUES ($1, $2, $3, $4, '', 'prévu', 'créneau', $5)
        RETURNING id, date_time AS "dateTime", purpose, notes, status, source, advisor, google_event_link AS "googleEventLink", synced_at AS "syncedAt"
      `,
      [req.v3User.id, slot.date_time, String(purpose).trim(), slot.advisor, new Date().toISOString()]
    );
    await client.query("COMMIT");
    return res.status(201).json(appointmentResult.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

app.post("/api/v3/cv/upload", requireAuthV3, upload.single("cv"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "Fichier CV requis." });
  }
  const result = await pgPool.query(
    `
      INSERT INTO v3_cvs (user_id, original_name, stored_name, mime_type, size, created_at)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id
    `,
    [req.v3User.id, req.file.originalname, req.file.filename, req.file.mimetype, req.file.size, new Date().toISOString()]
  );
  return res.status(201).json({
    id: result.rows[0].id,
    originalName: req.file.originalname,
    url: `/uploads/${req.file.filename}`,
    size: req.file.size,
  });
});

app.get("/api/v3/cv/latest", requireAuthV3, async (req, res) => {
  const cvResult = await pgPool.query(
    "SELECT id, original_name AS \"originalName\", stored_name AS \"storedName\", size, created_at AS \"createdAt\" FROM v3_cvs WHERE user_id = $1 ORDER BY id DESC LIMIT 1",
    [req.v3User.id]
  );
  const cv = cvResult.rows[0];
  if (!cv) {
    return res.json({ cv: null });
  }
  return res.json({ cv: { ...cv, url: `/uploads/${cv.storedName}` } });
});

app.get("/api/v3/google/status", requireAuthV3, async (req, res) => {
  const tokenResult = await pgPool.query(
    "SELECT user_id, updated_at AS \"updatedAt\" FROM v3_google_calendar_tokens WHERE user_id = $1",
    [req.v3User.id]
  );
  return res.json({
    configured: isGoogleCalendarConfigured(),
    connected: tokenResult.rows.length > 0,
    updatedAt: tokenResult.rows[0] ? tokenResult.rows[0].updatedAt : null,
  });
});

app.get("/api/v3/google/calendars", requireAuthV3, async (req, res) => {
  if (!isGoogleCalendarConfigured()) {
    return res.status(500).json({ error: "Google Agenda non configuré côté serveur." });
  }

  const oauthClient = await getGoogleClientForUser(req.v3User.id);
  if (!oauthClient) {
    return res.status(409).json({ error: "Connecte d'abord Google Agenda." });
  }

  try {
    const calendar = google.calendar({ version: "v3", auth: oauthClient });
    const response = await calendar.calendarList.list();
    const items = (response.data.items || []).map((item) => ({
      id: item.id,
      summary: item.summary,
      primary: item.primary === true,
      accessRole: item.accessRole,
    }));

    const refreshed = oauthClient.credentials || {};
    await pgPool.query(
      "UPDATE v3_google_calendar_tokens SET refresh_token = COALESCE($2, refresh_token), access_token = $3, expiry_date = $4, updated_at = $5 WHERE user_id = $1",
      [req.v3User.id, refreshed.refresh_token || null, refreshed.access_token || null, refreshed.expiry_date || null, new Date().toISOString()]
    );

    return res.json({ calendars: items });
  } catch (error) {
    const status = error && typeof error.code === "number" ? error.code : 502;
    if (status === 401 || status === 403) {
      return res.status(401).json({ error: "Session Google expirée, reconnecte Google Agenda." });
    }
    return res.status(502).json({ error: "Impossible de charger la liste des agendas Google." });
  }
});

app.post("/api/v3/google/connect", requireAuthV3, async (req, res) => {
  if (!isGoogleCalendarConfigured()) {
    return res.status(500).json({
      error: "Google Agenda non configuré côté serveur. Ajoute GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET.",
    });
  }

  const oauthClient = getGoogleOAuthClient();
  const state = buildAuthToken();
  googleOauthStates.set(state, { userId: req.v3User.id, createdAt: Date.now() });

  const authUrl = oauthClient.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: GOOGLE_CALENDAR_SCOPES,
    include_granted_scopes: true,
    state,
  });

  return res.json({ authUrl });
});

app.get("/api/v3/google/callback", async (req, res) => {
  if (!isGoogleCalendarConfigured()) {
    return res.redirect("/");
  }

  if (req.query.error) {
    return res.redirect("/v3.html?google=" + encodeURIComponent(String(req.query.error)));
  }

  const state = String(req.query.state || "");
  const code = String(req.query.code || "");
  if (!state || !code) {
    return res.redirect("/");
  }

  const stateData = googleOauthStates.get(state);
  googleOauthStates.delete(state);
  if (!stateData) {
    return res.redirect("/");
  }

  if (Date.now() - stateData.createdAt > 15 * 60 * 1000) {
    return res.redirect("/");
  }

  try {
    const oauthClient = getGoogleOAuthClient();
    const tokenResponse = await oauthClient.getToken(code);
    const tokens = tokenResponse.tokens || {};
    await pgPool.query(
      "INSERT INTO v3_google_calendar_tokens (user_id, refresh_token, access_token, expiry_date, scope, updated_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (user_id) DO UPDATE SET refresh_token = COALESCE(EXCLUDED.refresh_token, v3_google_calendar_tokens.refresh_token), access_token = EXCLUDED.access_token, expiry_date = EXCLUDED.expiry_date, scope = EXCLUDED.scope, updated_at = EXCLUDED.updated_at",
      [
        stateData.userId,
        tokens.refresh_token || null,
        tokens.access_token || null,
        tokens.expiry_date || null,
        tokens.scope || null,
        new Date().toISOString(),
      ]
    );
    return res.redirect("/");
  } catch (error) {
    console.error("Erreur callback Google:", error.message);
    return res.redirect("/");
  }
});

app.post("/api/v3/google/disconnect", requireAuthV3, async (req, res) => {
  await pgPool.query("DELETE FROM v3_google_calendar_tokens WHERE user_id = $1", [req.v3User.id]);
  return res.json({ message: "Google Agenda déconnecté." });
});
app.post("/api/v3/google/sync-appointment/:id", requireAuthV3, async (req, res) => {
  if (!isGoogleCalendarConfigured()) {
    return res.status(500).json({ error: "Google Agenda non configuré côté serveur." });
  }

  const appointmentId = Number(req.params.id);
  if (!appointmentId) {
    return res.status(400).json({ error: "Identifiant de rendez-vous invalide." });
  }

  const appointmentResult = await pgPool.query(
    "SELECT id, date_time AS \"dateTime\", purpose, advisor, notes, google_event_id AS \"googleEventId\", google_event_link AS \"googleEventLink\" FROM v3_appointments WHERE id = $1 AND user_id = $2",
    [appointmentId, req.v3User.id]
  );
  const appointment = appointmentResult.rows[0];
  if (!appointment) {
    return res.status(404).json({ error: "Rendez-vous introuvable." });
  }
  if (appointment.googleEventId) {
    return res.status(409).json({
      error: "Ce rendez-vous est déjà synchronisé avec Google Agenda.",
      eventLink: appointment.googleEventLink || null,
    });
  }

  const oauthClient = await getGoogleClientForUser(req.v3User.id);
  if (!oauthClient) {
    return res.status(409).json({ error: "Connecte d'abord Google Agenda." });
  }

  const startDate = new Date(appointment.dateTime);
  if (Number.isNaN(startDate.getTime())) {
    return res.status(400).json({ error: "Date du rendez-vous invalide." });
  }
  const endDate = new Date(startDate.getTime() + 60 * 60 * 1000);

  try {
    const calendarId = typeof req.body.calendarId === "string" && req.body.calendarId.trim()
      ? req.body.calendarId.trim()
      : "primary";

    const calendar = google.calendar({ version: "v3", auth: oauthClient });
    const response = await calendar.events.insert({
      calendarId,
      requestBody: {
        summary: appointment.purpose,
        description: appointment.notes || "Rendez-vous synchronisé depuis la plateforme.",
        location: appointment.advisor ? "Conseiller: " + appointment.advisor : undefined,
        start: { dateTime: startDate.toISOString() },
        end: { dateTime: endDate.toISOString() },
      },
    });

    const event = response.data || {};
    await pgPool.query(
      "UPDATE v3_appointments SET google_event_id = $1, google_event_link = $2, synced_at = $3 WHERE id = $4 AND user_id = $5",
      [event.id || null, event.htmlLink || null, new Date().toISOString(), appointment.id, req.v3User.id]
    );

    const refreshed = oauthClient.credentials || {};
    await pgPool.query(
      "UPDATE v3_google_calendar_tokens SET refresh_token = COALESCE($2, refresh_token), access_token = $3, expiry_date = $4, updated_at = $5 WHERE user_id = $1",
      [
        req.v3User.id,
        refreshed.refresh_token || null,
        refreshed.access_token || null,
        refreshed.expiry_date || null,
        new Date().toISOString(),
      ]
    );

    return res.json({ message: "Rendez-vous envoyé vers Google Agenda.", eventLink: event.htmlLink || null });
  } catch (error) {
    const status = error && typeof error.code === "number" ? error.code : 502;
    if (status === 401 || status === 403) {
      return res.status(401).json({ error: "Session Google expirée, reconnecte Google Agenda." });
    }
    return res.status(502).json({ error: "Impossible de synchroniser avec Google Agenda." });
  }
});


app.post("/api/v3/google/sync-all-appointments", requireAuthV3, async (req, res) => {
  if (!isGoogleCalendarConfigured()) {
    return res.status(500).json({ error: "Google Agenda non configuré côté serveur." });
  }

  const oauthClient = await getGoogleClientForUser(req.v3User.id);
  if (!oauthClient) {
    return res.status(409).json({ error: "Connecte d'abord Google Agenda." });
  }

  const calendarId = typeof req.body.calendarId === "string" && req.body.calendarId.trim()
    ? req.body.calendarId.trim()
    : "primary";

  const rows = (
    await pgPool.query(
      "SELECT id, date_time AS \"dateTime\", purpose, advisor, notes FROM v3_appointments WHERE user_id = $1 AND google_event_id IS NULL ORDER BY date_time ASC",
      [req.v3User.id]
    )
  ).rows;

  const calendar = google.calendar({ version: "v3", auth: oauthClient });
  let synced = 0;
  const failed = [];

  for (const appointment of rows) {
    const startDate = new Date(appointment.dateTime);
    if (Number.isNaN(startDate.getTime())) {
      failed.push({ id: appointment.id, reason: "Date invalide" });
      continue;
    }
    const endDate = new Date(startDate.getTime() + 60 * 60 * 1000);

    try {
      const response = await calendar.events.insert({
        calendarId,
        requestBody: {
          summary: appointment.purpose,
          description: appointment.notes || "Rendez-vous synchronisé depuis la plateforme.",
          location: appointment.advisor ? "Conseiller: " + appointment.advisor : undefined,
          start: { dateTime: startDate.toISOString() },
          end: { dateTime: endDate.toISOString() },
        },
      });

      const event = response.data || {};
      await pgPool.query(
        "UPDATE v3_appointments SET google_event_id = $1, google_event_link = $2, synced_at = $3 WHERE id = $4 AND user_id = $5",
        [event.id || null, event.htmlLink || null, new Date().toISOString(), appointment.id, req.v3User.id]
      );
      synced += 1;
    } catch (error) {
      failed.push({ id: appointment.id, reason: "Erreur Google API" });
    }
  }

  const refreshed = oauthClient.credentials || {};
  await pgPool.query(
    "UPDATE v3_google_calendar_tokens SET refresh_token = COALESCE($2, refresh_token), access_token = $3, expiry_date = $4, updated_at = $5 WHERE user_id = $1",
    [req.v3User.id, refreshed.refresh_token || null, refreshed.access_token || null, refreshed.expiry_date || null, new Date().toISOString()]
  );

  return res.json({
    totalPending: rows.length,
    synced,
    failed,
  });
});

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, "..", "..", "frontend", "pages", "v4.html"));
});

seedData()
  .then(async () => {
    await ensureV3Ready();
    app.listen(PORT, () => {
      console.log(`Serveur lancé sur http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Erreur lors de l'initialisation :", error);
    process.exit(1);
  });
