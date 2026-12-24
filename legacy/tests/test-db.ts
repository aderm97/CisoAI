
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config();

console.log("pg type:", typeof pg);
console.log("pg keys:", Object.keys(pg));
console.log("pg.Pool exists:", !!pg.Pool);

try {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    console.log("PG Pool created");

    const adapter = new PrismaPg(pool);
    console.log("Prisma Adapter created");

    const prisma = new PrismaClient({
        adapter,
        log: ["info", "warn", "error"]
    });
    console.log("Prisma Client constructed");

    await prisma.$connect();
    console.log("Prisma Connected!");

    await prisma.$disconnect();
    await pool.end();
} catch (e: any) {
    console.error("ERROR:", e);
    if (e.clientVersion) {
        console.error("Client Version:", e.clientVersion);
    }
}
