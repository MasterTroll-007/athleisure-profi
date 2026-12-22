FROM node:20-alpine3.20 AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && test -s dist/THIRD-PARTY-NOTICES.md

FROM nginx:1.30.9-alpine3.24
RUN apk upgrade --no-cache
COPY RUNTIME-NOTICES.md /usr/share/doc/fitness/
RUN apk add --no-cache spdx-licenses-text \
    && (cd /usr/share/spdx/text && cp GPL-2.0-only.txt GPL-3.0-only.txt LGPL-*-only.txt \
        MPL-2.0.txt Apache-2.0.txt /usr/share/doc/fitness/) \
    && apk del --no-network spdx-licenses-text \
    && apk query --from installed --fields name,version,origin,license,commit,url --format json '*' \
       > /usr/share/doc/fitness/alpine.json
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 3000
CMD ["nginx", "-g", "daemon off;"]
