# Frontend Dockerfile (Next.js)
FROM node:20-slim AS builder

WORKDIR /app

COPY package*.json ./
RUN npm install --legacy-peer-deps

COPY . .
# Set environment variables for build
ARG NEXT_PUBLIC_API_URL=http://localhost:3001
ARG AUTH_MODE=demo
# NextAuth requires AUTH_SECRET at build time for production builds
ARG AUTH_SECRET=temporary-build-secret-123
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV AUTH_MODE=$AUTH_MODE
ENV AUTH_SECRET=$AUTH_SECRET

RUN npm run build

FROM node:20-slim AS runner
WORKDIR /app

# Copy built files and set ownership to 'node' user
COPY --from=builder --chown=node:node /app/package*.json ./
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/node_modules ./node_modules

# Use non-root user 'node'
USER node

EXPOSE 3000
CMD ["npm", "run", "start"]
