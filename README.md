# Metalit Sales

A private website that helps the Metalit team find hotels, resorts, events and magazines, check their details, contact them, and manage customers.

| Folder | What it is |
|---|---|
| `web/` | The website: React, Vite, TypeScript |
| `engine/` | The research engine: Python, FastAPI |

Shreyash's backend is a separate part. See `HANDOFF_SHREYASH.md`. For what works today, see `FEATURES.md`.

## 1. See the website (no keys needed)

Install [Node.js](https://nodejs.org) 22.12 or newer. Then, in a terminal:

```bash
cd web
npm install
npm run dev
```

Open **http://localhost:5173**. The password of every demo account is `demo1234`.

| Email | Role |
|---|---|
| admin@example.com | Admin |
| sales@example.com | Sales |
| support@example.com | Support |

This is **demo mode**. Every hotel, person and message is invented, and nothing is really sent. To start again with fresh data, open the account menu and choose **Reset simulated data**.

### Try the full flow

1. Open **Research**, choose **Manali, luxury hotels**, then **Start search**.
2. Open the first result and choose **Approve**.
3. Change the email, then choose **Approve and send**. Wait until the stage is **Contacted**.
4. Choose **Simulate reply**, then **Human reply**. The follow-ups stop.
5. Open **Inbox** to read and answer the reply.
6. Choose **Create quote**, fill it in, then mark it as sent and accepted.
7. Choose **Turn into order**, create the invoice, and move the order to delivered.

**Simulate reply** and the role switch appear only with `npm run dev`. They are not in a production build.

## 2. Use live research (keys needed)

Install [Python](https://www.python.org) 3.11 or newer.

**Mac and Linux**

```bash
cd engine
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

**Windows (PowerShell)**

```powershell
cd engine
py -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env
```

Put your keys in `engine/.env`:

| Key | Needed for | Where to get it |
|---|---|---|
| `GOOGLE_PLACES_KEY` | Hotels | Google Cloud, enable "Places API (New)" |
| `BRAVE_SEARCH_KEY` | Events and magazines | Brave Search API dashboard |
| `ANTHROPIC_API_KEY` | Optional, better reading | Claude Console. Also set `LLM_PROVIDER=claude` |

These services can cost money. The daily limits in `.env` stop the engine from sending too many requests. Set a budget alert in each account too.

Start the engine and leave it running:

```bash
# Mac and Linux
uvicorn app.main:app --port 8000
# Windows
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

In `web/`, copy `.env.example` to `.env`, set `VITE_DATA_MODE=live`, and restart `npm run dev`. The top bar then says **Live research**.

Live mode starts empty, so invented hotels never mix with real ones. If a live search fails, the website shows the error. It never shows invented results instead.

**Emails are not really sent in live mode either.** Sending, login, orders and support stay simulated until the backend is connected.

## 3. Test and build

```bash
cd web && npm run typecheck && npm test && npm run build
cd engine && pip install -r requirements-dev.txt && python -m pytest
```

## Problems

| You see | Do this |
|---|---|
| "The research engine is not running" | Start the engine on port 8000 |
| "GOOGLE_PLACES_KEY is missing" | Add the key to `engine/.env` and restart the engine |
| "Port 5173 is already in use" | Close the other terminal that runs the website |
| The page is empty | Use `http://localhost:5173`, not the computer's network address |

## Safety

- Keys belong only in `engine/.env`. Everything in `web/.env` is visible in the browser.
- The engine has no login. Run it on your own computer, or behind the backend. Never open port 8000 to the internet.
- The simulated login is not security. Do not put this website online with real customer data before the backend is connected.
