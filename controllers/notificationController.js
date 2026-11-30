import { Op } from "sequelize";
import { Notification } from "../models/index.js";
import { asyncHandler, pageInfo, parseId } from "../utils/helpers.js";

const owned = (req, extra = {}) => ({ userId: req.user.id, ...extra });

export const notificationList = asyncHandler(async (req, res) => {
  const unread = req.query.filter === "unread";
  const where = owned(req, unread ? { readAt: null } : {});
  const pagination = pageInfo(req, await Notification.count({ where }));
  const notifications = await Notification.findAll({
    where, order: [["createdAt", "DESC"]], limit: pagination.limit, offset: pagination.offset
  });
  res.render("notifications", {
    title: "Notifications | DJs HRMS",
    notifications: notifications.map((row) => row.toJSON()),
    pagination,
    filter: unread ? "unread" : "all"
  });
});

export const notificationOpen = asyncHandler(async (req, res) => {
  const row = await Notification.findOne({ where: owned(req, { id: parseId(req.params.id) || 0 }) });
  if (!row) return res.redirect("/notifications");
  if (!row.readAt) await row.update({ readAt: new Date() });
  const href = String(row.href || "/notifications");
  res.redirect(href.startsWith("/") && !href.startsWith("//") ? href : "/notifications");
});

export const notificationToggle = asyncHandler(async (req, res) => {
  const row = await Notification.findOne({ where: owned(req, { id: parseId(req.params.id) || 0 }) });
  if (row) await row.update({ readAt: row.readAt ? null : new Date() });
  res.redirect("/notifications");
});

export const notificationDelete = asyncHandler(async (req, res) => {
  await Notification.destroy({ where: owned(req, { id: parseId(req.params.id) || 0 }) });
  req.flash("success_msg", "Notification deleted.");
  res.redirect("/notifications");
});

export const notificationsReadAll = asyncHandler(async (req, res) => {
  await Notification.update({ readAt: new Date() }, { where: owned(req, { readAt: null }) });
  req.flash("success_msg", "All notifications marked as read.");
  res.redirect("/notifications");
});

export const notificationsDeleteAll = asyncHandler(async (req, res) => {
  await Notification.destroy({ where: owned(req) });
  req.flash("success_msg", "All notifications deleted.");
  res.redirect("/notifications");
});
