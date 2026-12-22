# HomeLabHome: one container, port 7171, services.yaml and logos on /data.

# The build stage runs on the builder's own platform: its output (dist/) is plain JS, so a
# multi-platform build compiles once instead of under emulation for each target.
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=7171
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 7171
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO /dev/null "http://127.0.0.1:${PORT:-7171}/api/state" || exit 1
CMD ["node", "dist/server/index.js"]
