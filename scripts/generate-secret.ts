
import { randomBytes } from "crypto";

const secret = randomBytes(32).toString("hex");

console.log("🔐 Generated Secure Secrets for Production:");
console.log("");
console.log(`AUTH_SECRET="${secret}"`);
console.log(`NEXTAUTH_SECRET="${secret}"`);
console.log("");
console.log("Instructions:");
console.log("1. Copy the values above to your production .env file");
console.log("2. Ensure both AUTH_SECRET and NEXTAUTH_SECRET match");
console.log("3. Never commit .env to version control!");
