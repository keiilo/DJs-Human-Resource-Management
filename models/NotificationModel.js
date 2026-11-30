import { DataTypes } from "sequelize";
import { sequelize } from "./db.js";

const Notification = sequelize.define("Notification", {
  userId: { type: DataTypes.INTEGER, allowNull: false },
  type: { type: DataTypes.STRING(60), allowNull: false, defaultValue: "general" },
  title: { type: DataTypes.STRING(180), allowNull: false },
  detail: { type: DataTypes.TEXT, allowNull: true },
  href: { type: DataTypes.STRING(500), allowNull: true },
  icon: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "bell" },
  tone: { type: DataTypes.STRING(30), allowNull: false, defaultValue: "info" },
  readAt: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: "hr_notifications",
  indexes: [{ fields: ["userId", "readAt"] }]
});

export default Notification;
