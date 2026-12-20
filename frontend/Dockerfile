# Build stage
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN ONNXRUNTIME_NODE_INSTALL=skip npm ci
COPY . .
ENV VITE_BACKEND=spring
RUN npm run build

# Production stage
FROM nginx:1.25-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/nginx.conf
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
    CMD wget -qO- http://localhost:80/ || exit 1
CMD ["nginx", "-g", "daemon off;"]
