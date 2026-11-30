import { Op } from "sequelize";
import { Payroll, Employee, Attendance, Leave } from "../models/index.js";
import { asyncHandler, parseId, parseMoney, findEmployeeForUser, paginate } from "../utils/helpers.js";
import { isValidDate, eachDay, isRestDay, timeToMinutes } from "../utils/hr.js";
import { startOfMonthISO, endOfMonthISO, localDateISO, monthEndISO } from "../utils/format.js";
import { notifyEmployee } from "../services/notify.js";

const PAYROLL_STATUSES = ["Draft", "Processed", "Paid"];

export const payrollList = asyncHandler(async (req, res) => {
  const status = PAYROLL_STATUSES.includes(req.query.status) ? req.query.status : "";
  const month = /^\d{4}-\d{2}$/.test(req.query.month || "")
    ? req.query.month
    : localDateISO().slice(0, 7);

  const monthEnd = monthEndISO(month);
  const where = {
    periodStart: { [Op.between]: [`${month}-01`, monthEnd] }
  };
  if (status) where.status = status;

  const records = await Payroll.findAll({
    where,
    include: [
      { model: Employee, as: "employee", attributes: ["id", "firstName", "lastName", "employeeCode", "department"] }
    ],
    order: [["periodEnd", "DESC"], ["createdAt", "DESC"]]
  });

  const all = records.map((r) => r.toJSON());
  // The summary covers the whole month; the table shows 9 per page.
  const summary = {
    count: all.length,
    totalNet: all.reduce((sum, r) => sum + Number(r.netSalary || 0), 0),
    draft: all.filter((r) => r.status === "Draft").length,
    paid: all.filter((r) => r.status === "Paid").length
  };
  const { rows, pagination } = paginate(req, all);

  res.render("payroll", {
    title: "Payroll | DJs HRMS",
    rows,
    pagination,
    summary,
    month,
    monthEnd,
    status,
    statuses: PAYROLL_STATUSES
  });
});

export const payrollCreatePage = asyncHandler(async (req, res) => {
  const employees = await Employee.findAll({
    where: { status: "Active" },
    order: [["lastName", "ASC"]]
  });

  res.render("payroll-create", {
    title: "Create Payroll | DJs HRMS",
    employees: employees.map((e) => e.toJSON()),
    defaultStart: startOfMonthISO(),
    defaultEnd: endOfMonthISO(),
    statuses: PAYROLL_STATUSES
  });
});

export const payrollCreate = asyncHandler(async (req, res) => {
  const employeeId = parseId(req.body.employeeId);
  const employee = employeeId ? await Employee.findByPk(employeeId) : null;
  const periodStart = String(req.body.periodStart || "").trim();
  const periodEnd = String(req.body.periodEnd || "").trim();
  const basicSalary = req.body.basicSalary === "" ? Number(employee?.salary || 0) : parseMoney(req.body.basicSalary);
  const allowances = parseMoney(req.body.allowances);
  const overtime = parseMoney(req.body.overtime);
  const deductions = parseMoney(req.body.deductions);
  const status = PAYROLL_STATUSES.includes(req.body.status) ? req.body.status : "Draft";

  const errors = [];
  if (!employee) errors.push("Select a valid employee.");
  if (!isValidDate(periodStart) || !isValidDate(periodEnd)) errors.push("Provide a valid payroll period.");
  if (isValidDate(periodStart) && isValidDate(periodEnd) && periodEnd < periodStart) {
    errors.push("The period end cannot be before the period start.");
  }
  if (!basicSalary || basicSalary < 0) errors.push("Basic salary must be a positive amount.");

  if (errors.length) {
    req.flash("error_msg", errors.join(" "));
    return res.redirect("/payroll/create");
  }

  const duplicate = await Payroll.findOne({ where: { employeeId, periodStart, periodEnd } });
  if (duplicate) {
    req.flash("error_msg", "Payroll already exists for this employee and period.");
    return res.redirect("/payroll");
  }

  const [attendance, approvedLeaves] = await Promise.all([
    Attendance.findAll({ where: { employeeId, date: { [Op.between]: [periodStart, periodEnd] } } }),
    Leave.findAll({
      where: {
        employeeId,
        status: "Approved",
        startDate: { [Op.lte]: periodEnd },
        endDate: { [Op.gte]: periodStart }
      }
    })
  ]);

  const workingDays = [...eachDay(periodStart, periodEnd)].filter((day) => !isRestDay(day));
  const dailyRate = basicSalary / Math.max(1, workingDays.length);
  const lateMinutes = attendance.reduce((sum, row) => sum + Number(row.lateMinutes || 0), 0);
  const lateDeduction = Number(((lateMinutes * dailyRate) / 480).toFixed(2));
  const attendanceDays = attendance.filter((row) => row.status !== "Absent").length;
  const paidLeaveDates = new Set();
  approvedLeaves.filter((leave) => leave.type !== "Unpaid").forEach((leave) => {
    const start = leave.startDate > periodStart ? leave.startDate : periodStart;
    const end = leave.endDate < periodEnd ? leave.endDate : periodEnd;
    for (const day of eachDay(start, end)) if (!isRestDay(day)) paidLeaveDates.add(day);
  });
  const overtimeMinutes = attendance.reduce((sum, row) => {
    const checkIn = timeToMinutes(row.checkIn);
    const checkOut = timeToMinutes(row.checkOut);
    if (checkIn === null || checkOut === null || checkOut <= checkIn) return sum;
    // A workday starts at 08:00 for overtime purposes; arriving early never adds overtime.
    const worked = Math.max(0, checkOut - Math.max(checkIn, 8 * 60));
    return sum + Math.max(0, worked - 480);
  }, 0);
  const grossPay = basicSalary + allowances + overtime;
  const netSalary = grossPay - deductions - lateDeduction;

  const payroll = await Payroll.create({
    employeeId,
    periodStart,
    periodEnd,
    basicSalary,
    allowances,
    overtime,
    deductions,
    grossPay,
    lateMinutes,
    lateDeduction,
    attendanceDays,
    paidLeaveDays: paidLeaveDates.size,
    overtimeMinutes,
    netSalary,
    status,
    processedBy: req.user.id,
    paidAt: status === "Paid" ? new Date() : null
  });

  req.flash("success_msg", "Payroll record created.");
  res.redirect(`/payroll/${payroll.id}`);
});

export const payrollShow = asyncHandler(async (req, res) => {
  const payroll = await Payroll.findByPk(req.params.id, {
    include: [{ model: Employee, as: "employee" }]
  });

  if (!payroll) {
    req.flash("error_msg", "Payroll record not found.");
    return res.redirect(res.locals.isLimited ? "/my-payslips" : "/payroll");
  }

  if (res.locals.isLimited) {
    const employee = await findEmployeeForUser(req.user);
    // Employees see only their own payslips, and never a Draft.
    if (!employee || payroll.employeeId !== employee.id || payroll.status === "Draft") {
      return res.status(403).render("403", { title: "Access Denied | DJs HRMS" });
    }
  }

  res.render("payslip", {
    title: "Payslip | DJs HRMS",
    payroll: payroll.toJSON(),
    employee: payroll.employee ? payroll.employee.toJSON() : null,
    canManage: res.locals.isAdmin,
    statuses: PAYROLL_STATUSES
  });
});

export const payrollUpdateStatus = asyncHandler(async (req, res) => {
  const payroll = await Payroll.findByPk(req.params.id);

  if (!payroll) {
    req.flash("error_msg", "Payroll record not found.");
    return res.redirect("/payroll");
  }

  const status = PAYROLL_STATUSES.includes(req.body.status) ? req.body.status : null;
  if (!status) {
    req.flash("error_msg", "Invalid payroll status.");
    return res.redirect(`/payroll/${payroll.id}`);
  }

  await payroll.update({
    status,
    processedBy: req.user.id,
    paidAt: status === "Paid" ? payroll.paidAt || new Date() : null
  });

  if (["Processed", "Paid"].includes(status)) {
    await notifyEmployee(payroll.employeeId, {
      type: `payslip_${status.toLowerCase()}`,
      title: `Payslip ${status}`,
      detail: `Your payslip for ${payroll.periodStart} to ${payroll.periodEnd} is now ${status}.`,
      href: `/my-payslips/${payroll.id}`,
      icon: "wallet",
      tone: status === "Paid" ? "success" : "info"
    }, { except: req.user.id });
  }

  req.flash("success_msg", `Payroll marked as ${status}.`);
  res.redirect(`/payroll/${payroll.id}`);
});

export const payrollDelete = asyncHandler(async (req, res) => {
  const payroll = await Payroll.findByPk(req.params.id);

  if (!payroll) {
    req.flash("error_msg", "Payroll record not found.");
    return res.redirect("/payroll");
  }

  await payroll.destroy();
  req.flash("success_msg", "Payroll record deleted.");
  res.redirect("/payroll");
});

export const myPayslips = asyncHandler(async (req, res) => {
  const employee = await findEmployeeForUser(req.user);

  if (!employee) {
    return res.render("my-payslips", {
      title: "My Payslips | DJs HRMS",
      employee: null,
      rows: [],
      totalNet: 0
    });
  }

  const records = await Payroll.findAll({
    where: { employeeId: employee.id, status: { [Op.ne]: "Draft" } },
    order: [["periodEnd", "DESC"]]
  });

  // The total covers every payslip; the table shows 9 per page.
  const { rows, pagination } = paginate(req, records.map((r) => r.toJSON()));

  res.render("my-payslips", {
    title: "My Payslips | DJs HRMS",
    employee: employee.toJSON(),
    rows,
    pagination,
    totalNet: records.reduce((sum, r) => sum + Number(r.netSalary || 0), 0)
  });
});
