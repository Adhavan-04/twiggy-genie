FROM node:22-slim
RUN apt-get update && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN cd web && npm ci && npm run build
RUN cd server && npm ci
WORKDIR /app/server
ENV PORT=3000
EXPOSE 3000
CMD ["npm", "start"]
