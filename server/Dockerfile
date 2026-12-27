FROM node:24-alpine
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server/src ./src
COPY server/sql ./sql
COPY server/public ./public
COPY businesses /app/businesses
USER node
CMD ["node", "src/index.js"]
