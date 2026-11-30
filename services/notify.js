import { Op } from "sequelize";
import { Notification, User, Leave, PasswordReset, Employee } from "../models/index.js";

const safe = async (work, fallback = []) => {
  try { return await work(); }
  catch (error) {
    console.error("Notification delivery failed:", error.message);
    return fallback;
  }
};

const clean = (data) => ({
  type: String(data.type || "general").slice(0, 60),
  title: String(data.title || "Notification").slice(0, 180),
  detail: data.detail ? String(data.detail) : null,
  href: data.href ? String(data.href).slice(0, 500) : null,
  icon: String(data.icon || "bell").slice(0, 40),
  tone: String(data.tone || "info").slice(0, 30)
});

export const notifyUsers = (users, data, options = {}) => safe(async () => {
  const except = Number(options.except?.id || options.except || 0);
  const ids = [...new Set((Array.isArray(users) ? users : [users])
    .map((user) => Number(user?.id || user))
    .filter((id) => id > 0 && id !== except))];
  if (!ids.length) return [];
  return Notification.bulkCreate(ids.map((userId) => ({ userId, ...clean(data) })));
});

export const notifyRoles = (roles, data, options = {}) => safe(async () => {
  const users = await User.findAll({
    attributes: ["id"],
    where: { role: { [Op.in]: Array.isArray(roles) ? roles : [roles] } },
    raw: true
  });
  return notifyUsers(users, data, options);
});

export const notifyEmployee = (employeeId, data, options = {}) => safe(async () => {
  const users = await User.findAll({ attributes: ["id"], where: { employeeId }, raw: true });
  return notifyUsers(users, data, options);
});

export const notifyAccountingPostFailed = (detail, options = {}) =>
  notifyRoles(["admin"], {
    type: "accounting_post_failed",
    title: "Accounting post failed",
    detail,
    href: "/payroll",
    icon: "wallet",
    tone: "danger"
  }, options);

// One-time upgrade path: only seed outstanding work when the new table is empty.
export const backfillNotifications = () => safe(async () => {
  if (await Notification.count()) return [];
  const [leaves, resets, reviewers] = await Promise.all([
    Leave.findAll({ where: { status: "Pending" }, include: [{ model: Employee, as: "employee" }] }),
    PasswordReset.findAll({ where: { status: { [Op.in]: ["Pending", "Issued"] } } }),
    User.findAll({ attributes: ["id"], where: { role: { [Op.in]: ["admin", "staff"] } }, raw: true })
  ]);
  const rows = [];
  for (const leave of leaves) {
    const name = leave.employee ? `${leave.employee.firstName} ${leave.employee.lastName}` : "An employee";
    reviewers.forEach(({ id }) => rows.push({ userId: id, ...clean({
      type: "leave_filed", title: "Leave awaiting review",
      detail: `${name} filed ${leave.type} leave.`, href: `/leaves?status=Pending`, icon: "calendar", tone: "warning"
    }) }));
  }
  const admins = await User.findAll({ attributes: ["id"], where: { role: "admin" }, raw: true });
  resets.forEach(() => admins.forEach(({ id }) => rows.push({ userId: id, ...clean({
    type: "password_request", title: "Password reset awaiting review",
    detail: "A user requested HR approval to reset a password.", href: "/users#password-requests", icon: "settings", tone: "warning"
  }) })));
  return rows.length ? Notification.bulkCreate(rows) : [];
});
