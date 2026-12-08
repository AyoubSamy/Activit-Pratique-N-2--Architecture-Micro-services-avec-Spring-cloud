FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY angular.json tsconfig.json ./
COPY src ./src
RUN npm run build

FROM nginx:1.28-alpine
ENV GATEWAY_ADDRESS=gateway-service:8888 \
    NGINX_ENVSUBST_FILTER="^GATEWAY_ADDRESS$"
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist/ecom-frontend/browser/ /usr/share/nginx/html/
EXPOSE 80
