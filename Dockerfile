# Backend Dockerfile (API & Worker)
FROM node:20-slim

# Install system dependencies for Prisma and general utilities
RUN apt-get update && apt-get install -y openssl python3 make g++ && rm -rf /var/lib/apt/lists/*

# Create non-root user
RUN groupadd -r cisoai && useradd -r -g cisoai -m -s /sbin/nologin cisoai

# Set up app directory with proper ownership
RUN mkdir -p /app && chown cisoai:cisoai /app
WORKDIR /app

# Copy package files and set ownership
COPY --chown=cisoai:cisoai package*.json ./
COPY --chown=cisoai:cisoai prisma ./prisma/

# Switch to non-root user for installation
USER cisoai

# Install dependencies
RUN npm install

# Copy source code and set ownership
COPY --chown=cisoai:cisoai . .

# Generate Prisma client
RUN npx prisma generate

# Default command (can be overridden in docker-compose)
CMD ["npm", "run", "server"]
