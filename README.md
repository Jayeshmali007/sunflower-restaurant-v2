# Sunflower Restaurant

```
sunflower-restaurant/
├── backend/        Express + Socket.IO + PostgreSQL (Drizzle)  -> deploy on Render
│   ├── server.ts
│   ├── db/         schema.ts, index.ts, seed.ts
│   ├── lib/        razorpay.ts, pdfInvoice.ts, firebase-admin.ts
│   ├── middleware/ auth.ts
│   ├── types.ts    (copy of src/types.ts - keep both in sync)
│   ├── package.json  .env.example  render.yaml
└── (root)          React + Vite frontend (src/, index.html, vite.config.ts) -> deploy on Vercel
```

## 1. Backend on Render
1. Render -> New -> PostgreSQL. Copy the **Internal Database URL**.
2. Render -> New -> Web Service -> this repo. Settings:
   - Root Directory: `backend`
   - Build Command: `npm install`
   - Start Command: `npm start`
3. Environment: `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `APP_URL`,
   `CORS_ORIGINS=https://<your-vercel-site>.vercel.app`
4. Render Shell (once): `npm run db:push`
5. Check: `https://<backend>.onrender.com/api/health` -> `{"ok":true,"database":"connected"}`

## 2. Frontend on Vercel
Environment variable (before build): `VITE_API_URL=https://<backend>.onrender.com`
Build: `npm run build`, Output: `dist`. Add the Vercel domain in Firebase -> Authentication -> Authorized domains.

## Local development
```
cd backend && npm install && cp .env.example .env   # fill DATABASE_URL
npm run db:push && npm run dev                      # http://localhost:3000
# new terminal, project root:
npm install && npm run dev                          # Vite proxies /api and /socket.io to :3000
```

## Single service (everything on one Render service)
Root Directory empty. Build: `npm install --include=dev && npm run build && npm install --prefix backend`
Start: `npm start --prefix backend` (the backend serves `dist/` automatically). No `VITE_API_URL` needed.
