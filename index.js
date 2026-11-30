/*
    DJs Human Resource Management System
    Built on the XianFire Framework (Christian I. Cabrera, Mindoro State University)
*/

import "./config/env.js"; // must stay first: loads .env before anything reads process.env
import express from "express";
import path from "path";
import fs from "fs";
import os from "os";
import session from "express-session";
import flash from "connect-flash";
import hbs from "hbs";
import { fileURLToPath, pathToFileURL } from "url";
import { dirname } from "path";

import router from "./routes/index.js";
import { syncDatabase } from "./models/index.js";
import { attachUser } from "./middleware/authMiddleware.js";
import {
  formatDate,
  formatTime,
  formatDateTime,
  formatMoney,
  formatNumber
} from "./utils/format.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const SESSION_COOKIE_NAME = "hr.sid";

app.disable("x-powered-by");
if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));
// Full address of this site (for the link-preview image); https behind Nginx via trust proxy.
app.use((req, res, next) => {
  res.locals.siteUrl = `${req.protocol}://${req.get("host")}`;
  next();
});

app.use(
  session({
    name: SESSION_COOKIE_NAME,
    secret: process.env.SESSION_SECRET || "xianfire-hrms-dev-session-secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      // HTTPS-only cookie in production. COOKIE_SECURE=false lets a server without HTTPS yet
      // (plain http://<ip>) keep users signed in.
      secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : process.env.NODE_ENV === "production",
      maxAge: 1000 * 60 * 60 * 8
    }
  })
);
app.use(flash());

app.engine("xian", async (filePath, options, callback) => {
  try {
    const originalPartialsDir = hbs.partialsDir;
    hbs.partialsDir = path.join(__dirname, "views");

    const result = await new Promise((resolve, reject) => {
      hbs.__express(filePath, options, (err, html) => {
        if (err) return reject(err);
        resolve(html);
      });
    });

    hbs.partialsDir = originalPartialsDir;
    callback(null, result);
  } catch (err) {
    callback(err);
  }
});

app.set("views", path.join(__dirname, "views"));
app.set("view engine", "xian");

// Partials are registered synchronously so every route has them available.
const partialsDir = path.join(__dirname, "views", "partials");
fs.readdirSync(partialsDir)
  .filter((file) => file.endsWith(".xian"))
  .forEach((file) => {
    hbs.registerPartial(
      file.replace(".xian", ""),
      fs.readFileSync(path.join(partialsDir, file), "utf8")
    );
  });

hbs.registerHelper("eq", (a, b) => a === b);
hbs.registerHelper("concat", (...args) => args.slice(0, -1).join(""));
hbs.registerHelper("array", (...args) => args.slice(0, -1));
hbs.registerHelper("urlEncode", (value) => encodeURIComponent(String(value ?? "")));
hbs.registerHelper("ne", (a, b) => a !== b);
hbs.registerHelper("gt", (a, b) => Number(a) > Number(b));
hbs.registerHelper("startsWith", (value, prefix) => String(value || "").startsWith(prefix));
hbs.registerHelper("formatDate", formatDate);
hbs.registerHelper("formatTime", formatTime);
hbs.registerHelper("formatDateTime", formatDateTime);
hbs.registerHelper("formatMoney", formatMoney);
hbs.registerHelper("formatNumber", formatNumber);
hbs.registerHelper("add", (...args) => args.slice(0, -1).reduce((sum, value) => sum + Number(value || 0), 0));
hbs.registerHelper("dash", (value) => (value === 0 ? 0 : value || "—"));
hbs.registerHelper("json", (value) => JSON.stringify(value));

// What kind of change a POST made, so the success banner can be coloured:
// add = green, edit = blue, delete = red (views/partials/flash.xian).
const actionKind = (path) => {
  if (/\/(delete|reject|dismiss|delete-all)$/.test(path)) return "delete";
  if (/\/(create|approve|check-in)$/.test(path) || ["/departments", "/users", "/login", "/register"].includes(path)) return "add";
  return "edit";
};

app.use((req, res, next) => {
  // Every success message set while handling a POST remembers its kind.
  const flash = req.flash.bind(req);
  req.flash = (type, message) => {
    if (type === "success_msg" && message !== undefined && req.method === "POST") flash("success_kind", actionKind(req.path));
    return flash(type, message);
  };
  res.locals.success_msg = req.flash("success_msg");
  res.locals.success_kind = req.flash("success_kind").pop() || "add";
  res.locals.error_msg = req.flash("error_msg");
  next();
});

app.use(attachUser);
app.use("/", router);

app.use((req, res) => {
  res.status(404).render("404", { title: "Page Not Found | DJs HRMS" });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error("❌ Request failed:", err);
  if (res.headersSent) return;
  res.status(500).render("500", { title: "Server Error | DJs HRMS" });
});

export default app;

// Resolves once the server is listening and the database is ready.
export const startServer = async (port = PORT) => {
  await syncDatabase();
  console.log(`Database: ${process.env.DB_HOST || "localhost"}/${process.env.DB_NAME || "ERP"}`);
  console.log("✅ Connected to MySQL");

  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      const addresses = Object.values(os.networkInterfaces())
        .flat()
        .filter((item) => item && item.family === "IPv4" && !item.internal)
        .map((item) => item.address);
      [...new Set(addresses)].forEach((address) => console.log(`LAN: http://${address}:${port}`));
      console.log(`🔥 XianFire running at http://localhost:${port}`);
      resolve(server);
    });
    server.on("error", reject);
  });
};

// Auto-start only when executed directly (node index.js), or as the script pm2 runs
// (pm2 starts its own wrapper, so argv[1] is not index.js there; it passes pm_exec_path instead).
const runsAsMain = (file) => Boolean(file) && import.meta.url === pathToFileURL(path.resolve(file)).href;
const isDirectRun = runsAsMain(process.argv[1]) || runsAsMain(process.env.pm_exec_path);

if (isDirectRun && !process.env.XIAN_ELECTRON) {
  startServer().catch((err) => {
    console.error("❌ Failed to start:", err.message);
    process.exit(1);
  });
}
