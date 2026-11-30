// Starting data so the system can be opened right after `npm run dev` on a new computer:
// the standard departments and three default accounts, one for each role.
// Runs on every start but only creates what is missing; it never changes an existing account
// or its password. Set DEFAULT_ACCOUNTS=false in .env to stop creating the default accounts.
// On a public server, set DEFAULT_ADMIN_PASSWORD / DEFAULT_STAFF_PASSWORD / DEFAULT_EMPLOYEE_PASSWORD
// in .env before the first start, so the passwords written in the README do not work there.
import bcrypt from "bcrypt";
import { User, Employee, Department } from "./index.js";
import { generateEmployeeCode } from "../utils/helpers.js";

const passwordFor = (role, fallback) => {
  const value = String(process.env[`DEFAULT_${role.toUpperCase()}_PASSWORD`] || "");
  return value.length >= 8 ? value : fallback;
};

export const DEFAULT_ACCOUNTS = [
  { role: "admin", name: "Administrator", email: "admin@djshrms.com", password: passwordFor("admin", "Admin@2026") },
  { role: "staff", name: "HR Staff", email: "staff@djshrms.com", password: passwordFor("staff", "Staff@2026") },
  { role: "employee", name: "Juan Dela Cruz", email: "employee@djshrms.com", password: passwordFor("employee", "Employee@2026") }
];

const DEFAULT_DEPARTMENTS = [
  { name: "Human Resources", code: "HR" },
  { name: "Finance", code: "FIN" },
  { name: "Information Technology", code: "IT" },
  { name: "Operations", code: "OPS" },
  { name: "Sales", code: "SALES" }
];

const today = () => new Date().toISOString().slice(0, 10);

// The default employee account needs an employee record so its dashboard, attendance,
// leave and payslip pages have something to show.
const defaultEmployeeRecord = async (account) => {
  const existing = await Employee.findOne({ where: { email: account.email } });
  if (existing) return existing;
  return Employee.create({
    employeeCode: await generateEmployeeCode(),
    firstName: "Juan",
    lastName: "Dela Cruz",
    email: account.email,
    phone: "09171234567",
    department: "Operations",
    position: "Service Crew",
    salary: 15000,
    dateHired: today(),
    status: "Active"
  });
};

export const seedDefaults = async () => {
  if ((await Department.count()) === 0) {
    await Department.bulkCreate(DEFAULT_DEPARTMENTS);
    console.log("  ➕ Default departments added");
  }

  if (String(process.env.DEFAULT_ACCOUNTS || "true").toLowerCase() === "false") return;

  for (const account of DEFAULT_ACCOUNTS) {
    if (await User.findOne({ where: { email: account.email } })) continue;
    const employee = account.role === "employee" ? await defaultEmployeeRecord(account) : null;
    await User.create({
      name: account.name,
      email: account.email,
      password: await bcrypt.hash(account.password, 10),
      role: account.role,
      employeeId: employee ? employee.id : null
    });
    // A password set in .env is not printed (server logs are kept).
    const shown = process.env[`DEFAULT_${account.role.toUpperCase()}_PASSWORD`] ? "(password from .env)" : account.password;
    console.log(`  ➕ Default ${account.role} account: ${account.email} / ${shown}`);
  }
};
