import "./config/env.js";
import os from "node:os";
import { sequelize } from "./models/index.js";

const port = process.env.PORT || 3000;

try {
  await sequelize.authenticate();
  console.log(`Database OK: ${process.env.DB_HOST || "localhost"}/${process.env.DB_NAME || "ERP"}`);
  console.log(`Local: http://localhost:${port}`);
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((item) => item && item.family === "IPv4" && !item.internal)
    .map((item) => item.address);
  [...new Set(addresses)].forEach((address) => console.log(`LAN: http://${address}:${port}`));
} catch (error) {
  console.error(`Database connection failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await sequelize.close().catch(() => {});
}
