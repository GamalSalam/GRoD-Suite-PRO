# GRoD Suite — Frontend (No Proprietary Equations)

This folder contains **only** the frontend UI pages, styles, icons, equipment dropdown catalogs, and API clients.
All proprietary GRoD 2.0 and GSDyno engineering equations run privately on the Cloudflare Worker:

`https://grod-suite-api.gamal-salama86.workers.dev`

Change the API URL anytime in `js/suite-config.js`.

## Push to GitHub

```bash
cd frontend-public
git init
git add .
git commit -m "GRoD Suite frontend (API-backed)"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_FRONTEND_REPO.git
git push -u origin main
```

Then enable **GitHub Pages** or connect the repo to **Cloudflare Pages**, and add that site URL to `ALLOWED_ORIGINS` in `cloudflare-worker/wrangler.toml`.
