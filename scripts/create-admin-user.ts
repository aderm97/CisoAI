/**
 * Create Admin User Script
 * 
 * Creates the initial admin user with a hashed password.
 */

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
    const email = 'admin@cisoai.com';
    const password = 'demo-change-me1';
    const passwordHash = await bcrypt.hash(password, 10);

    // First, ensure we have an organization
    let org = await prisma.organization.findFirst();
    if (!org) {
        org = await prisma.organization.create({
            data: {
                name: 'CisoAI',
                slug: 'cisoai',
            }
        });
        console.log('Created organization:', org.name);
    }

    // Check if user exists
    const existingUser = await prisma.user.findUnique({
        where: { email }
    });

    if (existingUser) {
        // Update password
        await prisma.user.update({
            where: { email },
            data: { passwordHash }
        });
        console.log('Updated password for:', email);
    } else {
        // Create user
        await prisma.user.create({
            data: {
                email,
                name: 'Admin',
                passwordHash,
                role: 'ADMIN',
                organizationId: org.id,
            }
        });
        console.log('Created user:', email);
    }

    console.log('\n✅ Admin user ready!');
    console.log('Email:', email);
    console.log('Password:', password);
}

main()
    .catch(console.error)
    .finally(() => prisma.$disconnect());
