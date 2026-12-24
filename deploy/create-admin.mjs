// CisoAI - create or reset an ADMIN login for AUTH_MODE=production.
// Runs inside the app image (no tsx needed). Prompts for email and password;
// the password is never echoed or logged.
//
//   ssh -t cisoai@<server> "docker compose -p cisoai -f /opt/cisoai/app/deploy/docker-compose.prod.yml \
//       --env-file /opt/cisoai/.env run --rm --no-deps api node deploy/create-admin.mjs"
//
// Non-interactive: pass ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME as env vars.
import readline from "node:readline";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

function ask(question, { hidden = false } = {}) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
        rl._writeToOutput = (s) => {
            if (s.includes(question)) rl.output.write(s);
            else if (s.includes("\n") || s.includes("\r")) rl.output.write("\n");
        };
    }
    return new Promise((resolve) => rl.question(question, (answer) => { rl.close(); resolve(answer); }));
}

function fail(msg) {
    console.error(`✖ ${msg}`);
    process.exit(1);
}

const email = (process.env.ADMIN_EMAIL || (await ask("Admin email: "))).trim().toLowerCase();
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail("That is not a valid email address.");

let password = process.env.ADMIN_PASSWORD;
if (!password) {
    password = await ask("Password (min 12 chars): ", { hidden: true });
    const again = await ask("Repeat password: ", { hidden: true });
    if (password !== again) fail("Passwords do not match.");
}
if (password.length < 12) fail("Password must be at least 12 characters.");

const name = process.env.ADMIN_NAME || "Admin";
const prisma = new PrismaClient();

try {
    // Same default org the API seeds on startup.
    const org = await prisma.organization.upsert({
        where: { slug: "default" },
        update: {},
        create: { id: "default-org", name: "TYGR Security Operations", slug: "default" },
    });

    const passwordHash = await bcrypt.hash(password, 12);
    const existing = await prisma.user.findUnique({ where: { email } });
    const user = await prisma.user.upsert({
        where: { email },
        update: { passwordHash, role: "ADMIN" },
        create: { email, name, passwordHash, role: "ADMIN", organizationId: org.id },
    });

    console.log(`✔ ${existing ? "Updated" : "Created"} admin ${user.email} in org "${org.slug}".`);
} catch (err) {
    fail(err?.message || String(err));
} finally {
    await prisma.$disconnect();
}
