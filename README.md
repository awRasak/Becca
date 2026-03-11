# Becca Backend

Runs 24/7 on Render (free tier). Fires your daily briefings by email even when your laptop is off.

---

## Deploy in 5 minutes

### 1 — Get a free Resend API key
1. Go to [resend.com](https://resend.com) → Sign up (free, no credit card)
2. Go to **API Keys** → **Create API Key** → copy it

### 2 — Push to GitHub
```bash
git init
git add .
git commit -m "Becca backend"
git remote add origin https://github.com/YOUR_USERNAME/becca-server.git
git push -u origin main
```

### 3 — Deploy to Render
1. Go to [render.com](https://render.com) → Sign up with GitHub
2. Click **New → Web Service** → connect your `becca-server` repo
3. Render auto-detects `render.yaml` — click **Deploy**
4. Wait ~2 minutes → copy your service URL (e.g. `https://becca-backend.onrender.com`)

### 4 — Connect in Becca
1. Open Becca → Settings (⚙️) → **Backend** section
2. Paste your Render URL
3. Enter your email
4. Enter your Resend API key
5. Enter your Anthropic API key
6. Click **Connect** — Becca syncs your schedule and watchlist automatically

---

## How it works

- Every minute the server checks if any schedule matches the current UTC time
- If yes, it runs the full briefing pipeline: web search → Jina page fetch → Claude summary
- Sends a beautifully formatted HTML email via Resend
- Your watchlist and profile sync automatically every time you make a change in Becca

---

## API endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/` | Health check |
| POST | `/api/schedule` | Register or update schedule |
| GET | `/api/schedule/:id` | Get schedule status |
| POST | `/api/schedule/:id/pause` | Pause briefings |
| POST | `/api/schedule/:id/resume` | Resume briefings |
| DELETE | `/api/schedule/:id` | Delete schedule |
| POST | `/api/schedule/:id/run-now` | Send a test briefing immediately |
| POST | `/api/schedule/:id/topics` | Sync watchlist changes |

---

## Notes

- The free Render plan spins down after 15 minutes of inactivity. To keep it always on, upgrade to the $7/month Starter plan or add a free uptime monitor (e.g. [UptimeRobot](https://uptimerobot.com))
- Times are stored in UTC. Becca converts your local time to UTC automatically when registering the schedule
- Your Anthropic and Resend API keys are stored encrypted in the SQLite database on Render's persistent disk
