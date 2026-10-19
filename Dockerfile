# Cloud Run image: builds the website export and API bundle, then ships only
# the built files. Secrets come from Cloud Run settings, never from this image.
FROM node:24.22.0-slim AS build
WORKDIR /app
RUN npm install -g pnpm@10.26.1
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @workspace/api-server run build:website

FROM node:24.22.0-slim
ENV NODE_ENV=production
WORKDIR /app
# The server locates the website by searching upward for pnpm-workspace.yaml.
COPY --from=build /app/pnpm-workspace.yaml ./
COPY --from=build /app/artifacts/api-server/dist ./artifacts/api-server/dist
COPY --from=build /app/artifacts/mobile/web-dist ./artifacts/mobile/web-dist
# Public Supabase root CA, for DATABASE_URL's sslrootcert=/app/certs/supabase-ca-2021.crt
COPY certs/supabase-ca-2021.crt ./certs/
USER node
CMD ["node", "--enable-source-maps", "artifacts/api-server/dist/index.mjs"]
