#!/bin/bash

# MedusaX Integration Setup Script
# This script sets up the integrated CisoAI + MedusaX platform

set -e

echo "╔════════════════════════════════════════════════════════════╗"
echo "║      MedusaX Platform Integration Setup                    ║"
echo "╚════════════════════════════════════════════════════════════╝"
echo ""

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

# Check prerequisites
echo -e "${YELLOW}[1/7]${NC} Checking prerequisites..."

if ! command -v docker &> /dev/null; then
    echo -e "${RED}✗ Docker is not installed${NC}"
    exit 1
fi

if ! command -v node &> /dev/null; then
    echo -e "${RED}✗ Node.js is not installed${NC}"
    exit 1
fi

if ! command -v npm &> /dev/null; then
    echo -e "${RED}✗ npm is not installed${NC}"
    exit 1
fi

echo -e "${GREEN}✓ Prerequisites OK${NC}"
echo ""

# Install dependencies
echo -e "${YELLOW}[2/7]${NC} Installing Node.js dependencies..."
npm install
echo -e "${GREEN}✓ Dependencies installed${NC}"
echo ""

# Build workspace Docker image
echo -e "${YELLOW}[3/7]${NC} Building workspace container image..."
docker build -f Dockerfile.workspace -t cisoai-workspace:latest .
echo -e "${GREEN}✓ Workspace image built${NC}"
echo ""

# Create Docker network
echo -e "${YELLOW}[4/7]${NC} Creating Docker network..."
docker network inspect cisoai-network &> /dev/null || docker network create cisoai-network
echo -e "${GREEN}✓ Network ready${NC}"
echo ""

# Start infrastructure
echo -e "${YELLOW}[5/7]${NC} Starting PostgreSQL and Redis..."
docker-compose up -d postgres redis
echo "Waiting for services to be healthy..."
sleep 10
echo -e "${GREEN}✓ Infrastructure running${NC}"
echo ""

# Generate Prisma client and run migrations
echo -e "${YELLOW}[6/7]${NC} Setting up database schema..."

if [ ! -f ".env" ]; then
    echo -e "${YELLOW}⚠ No .env file found. Creating from example...${NC}"
    cp .env.example .env
    echo -e "${RED}⚠ IMPORTANT: Update .env with your ANTHROPIC_API_KEY${NC}"
fi

npx prisma generate
npx prisma migrate deploy || {
    echo -e "${YELLOW}⚠ Migration failed. Trying db push...${NC}"
    npx prisma db push
}

echo -e "${GREEN}✓ Database ready${NC}"
echo ""

# Seed organization
echo -e "${YELLOW}[7/7]${NC} Seeding default organization..."
node -e "
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function seed() {
  await prisma.organization.upsert({
    where: { id: 'default-org' },
    update: {},
    create: {
      id: 'default-org',
      name: 'TYGR Security Operations',
      slug: 'tygr-security'
    }
  });
  console.log('✓ Organization seeded');
  await prisma.\$disconnect();
}

seed().catch(console.error);
" || echo -e "${YELLOW}⚠ Seeding skipped (will happen on first server start)${NC}"

echo ""
echo -e "${GREEN}════════════════════════════════════════════════════════════${NC}"
echo -e "${GREEN}✓ MedusaX Integration Setup Complete!${NC}"
echo -e "${GREEN}════════════════════════════════════════════════════════════${NC}"
echo ""
echo "Next steps:"
echo ""
echo "  1. Update your .env file with ANTHROPIC_API_KEY"
echo ""
echo "  2. Start the platform:"
echo "     ${GREEN}npm run dev${NC}        # API server (port 3001)"
echo "     ${GREEN}npm run worker${NC}     # Background worker"
echo "     ${GREEN}npm run dev:ui${NC}     # Frontend (port 3000)"
echo ""
echo "  3. Or start everything at once:"
echo "     ${GREEN}npm run dev:all${NC}"
echo ""
echo "  4. Access the platform:"
echo "     • API:       http://localhost:3001"
echo "     • Frontend:  http://localhost:3000"
echo "     • AI Shell:  http://localhost:3000/dashboard/shell/:id"
echo "     • Dashboard: http://localhost:3000/dashboard/executive"
echo ""
echo "  5. Test WebSocket connections:"
echo "     ${GREEN}npm install -g wscat${NC}"
echo "     ${GREEN}wscat -c ws://localhost:3001/ws/shell/test-123${NC}"
echo ""
echo "For detailed documentation, see:"
echo "  • ${GREEN}MEDUSAX_INTEGRATION.md${NC} - Integration guide"
echo "  • ${GREEN}README.md${NC}              - General overview"
echo ""
