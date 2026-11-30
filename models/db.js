import { Sequelize } from "sequelize";

const DB_NAME = process.env.DB_NAME || "ERP";
const options = {
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  dialect: "mysql",
  logging: false
};

export const sequelize = new Sequelize(DB_NAME, process.env.DB_USER || "root", process.env.DB_PASS || "", options);

// Creates the database on a new computer, so `npm run dev` works without `npm run migrate` first.
export const ensureDatabase = async () => {
  const server = new Sequelize("", process.env.DB_USER || "root", process.env.DB_PASS || "", options);
  try {
    await server.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME.replace(/`/g, "")}\``);
  } finally {
    await server.close().catch(() => {});
  }
};
