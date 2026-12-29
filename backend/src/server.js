import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import prisma from "./config/database.js";
import authRoutes from "./modules/auth/auth.routes.js";
import leadRoutes from "./modules/leads/lead.routes.js";
import followUpRoutes from "./modules/followups/followup.routes.js";
import dashboardRoutes from "./modules/dashboard/dashboard.routes.js";
import userRoutes from "./modules/users/user.routes.js";
import teamRoutes from "./modules/teams/team.routes.js";
import leadImportRoutes from "./modules/lead-import/leadImport.routes.js";
import callingRoutes from "./modules/calling/calling.routes.js";
import whatsappRoutes from "./modules/whatsapp/whatsapp.routes.js";
import automationRoutes from "./modules/automation/automation.routes.js";
import reportsRoutes from "./modules/reports/reports.routes.js";
import notificationsRoutes from "./modules/notifications/notifications.routes.js";
import settingsRoutes from "./modules/settings/settings.routes.js";
import auditRoutes from "./modules/audit/audit.routes.js";
import searchRoutes from "./modules/search/search.routes.js";
import { processFollowUpReminders } from "./modules/automation/automation.service.js";


dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const isProduction = process.env.NODE_ENV === "production";

const configuredOrigins = (
  process.env.CORS_ALLOWED_ORIGINS ||
  "http://localhost:53570,http://localhost:5173,http://localhost:3000"
)
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const devLocalhostOriginPattern = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin) {
      return callback(null, true);
    }
    if (configuredOrigins.includes(origin)) {
      return callback(null, true);
    }
    if (!isProduction && devLocalhostOriginPattern.test(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`Origin ${origin} not allowed by CORS`), false);
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "Accept", "X-Requested-With"],
  credentials: true,
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
app.use(helmet());

app.use(
  express.json({
    limit: "5mb",
    verify: (req, _res, buf) => {
      if (req.originalUrl?.startsWith("/api/v1/whatsapp/webhook")) {
        req.rawBody = buf;
      }
    },
  })
);
app.use(express.urlencoded({ extended: true }));
app.use("/api/v1/leads", leadRoutes);
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/followups", followUpRoutes);
app.use("/api/v1/dashboard", dashboardRoutes);
app.use("/api/v1/users", userRoutes);
app.use("/api/v1/teams", teamRoutes);
app.use("/api/v1/lead-import", leadImportRoutes);
app.use("/api/v1/calling", callingRoutes);
app.use("/api/v1/whatsapp", whatsappRoutes);
app.use("/api/v1/automation", automationRoutes);
app.use("/api/v1/reports", reportsRoutes);
app.use("/api/v1/notifications", notificationsRoutes);
app.use("/api/v1/settings", settingsRoutes);
app.use("/api/v1/audit-logs", auditRoutes);
app.use("/api/v1/search", searchRoutes);

app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Lead Management CRM API is running",
    version: "1.0.0",
  });
});

app.get("/api/v1/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Backend is healthy",
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/v1/health/database", async (req, res) => {
  try {
    await prisma.$connect();

    const result = await prisma.$queryRaw`
      SELECT current_database() AS database_name,
             NOW() AS database_time
    `;

    res.status(200).json({
      success: true,
      message: "Prisma connected to PostgreSQL successfully",
      database: result[0].database_name,
      databaseTime: result[0].database_time,
    });
  } catch (error) {
    console.error("Prisma connection error:", error.message);

    res.status(500).json({
      success: false,
      message: "Database connection failed",
    });
  }
});

app.listen(PORT, () => {
  console.log(`CRM Backend running on port ${PORT}`);
  if (process.env.NODE_ENV !== "test") {
    const REMINDER_INTERVAL_MS = 5 * 60 * 1000;
    setInterval(() => {
      processFollowUpReminders().catch((err) => {
        console.error("Follow-up reminder sweep error:", err.message);
      });
    }, REMINDER_INTERVAL_MS).unref();
  }
});