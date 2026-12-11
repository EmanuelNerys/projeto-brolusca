FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
EXPOSE 8788
# --ip 0.0.0.0 para ser acessível de fora do container
CMD ["npx", "wrangler", "pages", "dev", "public", "--ip", "0.0.0.0", "--port", "8788"]
