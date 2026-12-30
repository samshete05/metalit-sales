# Metalit Sales

A private website that helps the Metalit team find hotels, resorts, events and magazines, check their details, contact them, and manage customers.

| Folder | What it is |
|---|---|
| `web/` | The website: React, Vite, TypeScript |
| `engine/` | The research engine: Python, FastAPI |

Shreyash's backend is a separate part. See `BACKEND.md` and `FRONTEND.md`. For what works today, see `FEATURES.md`.

## The website now

Everybody signs in with an email and a password. All pages show real data only.

| Pages | Where the data is |
|---|---|
| Home, Research, Review, Leads, Events and magazines, Outreach, Inbox, Customers, Orders, Support, Settings | The engine, in its own database |
| Properties, Messages, Replies | Shreyash's backend |

**What happens by itself**

- **Follow-up emails.** An admin approves the first email. Its follow-ups then leave alone, Monday to Saturday from 9:00 to 18:00. They stop when the hotel replies.
- **Events and magazines.** The daily search starts as soon as `BRAVE_SEARCH_KEY` is in the engine. Home shows the best 5.
- **New hotels, automatic answers and order emails** start when an admin switches them on in **Settings, Automation**. The hotel search uses your Google limit.

A part without its key says "Not connected". It never pretends to work.

**Saving in Shreyash's backend is off.** `VITE_ALLOW_WRITES=true` lets Properties and Replies change a lead's status and priority. Keep it `false` until the team agrees.

**Test it with made-up data.** Never test on the live backend. In `web/`, use two terminals:

```bash
npm run fake:backend
npm run fake:web
```

Open **http://localhost:5180** and sign in with any email and password. To test a slow server, open `http://localhost:8787/control?delay=7000`. Use `delay=0` to end the test.

## 1. See the full demo (no keys needed)

Install [Node.js](https://nodejs.org) 22.12 or newer. Then, in a terminal:

```bash
cd web
npm install
npm run dev
```

First put `VITE_SHOW_ALL_PAGES=true` in `web/.env`, and leave the three backend values empty.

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

**The engine needs a login.** Fill in these three lines in `engine/.env`. Without them it refuses everybody:

| Line | Value |
|---|---|
| `SUPABASE_URL` | The same as `VITE_SUPABASE_URL` in `web/.env` |
| `SUPABASE_PUBLISHABLE_KEY` | The same as `VITE_SUPABASE_PUBLISHABLE_KEY` in `web/.env` |
| `BACKEND_URL` | `https://metalitos.onrender.com/api/v1` |

Then put your search keys in the same file:

| Key | Needed for | Where to get it |
|---|---|---|
| `GOOGLE_PLACES_KEY` | Hotels | Google Cloud, enable "Places API (New)" |
| `BRAVE_SEARCH_KEY` | Events and magazines | Brave Search API dashboard |
| `ANTHROPIC_API_KEY` | Optional, better reading | Claude Console. Also set `LLM_PROVIDER=claude` |

These services can cost money. The daily limits in `.env` stop the engine from sending too many requests. Set a budget alert in each account too.

Each user can start 10 searches a day and have 2 open at once. One search runs at a time, and the others wait in a queue. You can change these numbers in `engine/.env`.

Start the engine and leave it running:

```bash
# Mac and Linux
uvicorn app.main:app --port 8000
# Windows
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

In `web/`, copy `.env.example` to `.env`, fill in the backend values, and restart `npm run dev`. Research then says **Live research**. Events and magazines appear there only when the engine has `BRAVE_SEARCH_KEY`.

If a live search fails, the website shows the error. It never shows invented results instead.

### Connect email, calls, WhatsApp and Instagram

Every line is in `engine/.env.example` with a short explanation. Fill in one part at a time and restart the engine. **Settings, Connections** shows what works.

| Part | What you need | Then do this |
|---|---|---|
| Email | A mailbox used only for this website, its password, and its SMTP and IMAP addresses | Send yourself one test email first |
| Calls | A Plivo account, a Plivo number and the team's phone number | In Plivo, set the number's answer address to `<engine>/hooks/plivo/incoming` |
| WhatsApp | A Meta app with the Metalit number on the WhatsApp Cloud API | In Meta, add the webhook `<engine>/hooks/meta` with your verify token, and choose "messages" |
| Instagram | The professional Instagram account, linked to the same Meta app | The same webhook address |
| Invoices | Metalit's address and GST number | Fill in **Settings, Business** |
| Quotes | Products and prices | Fill in **Settings, Products** |

Calls and incoming WhatsApp or Instagram messages need `PUBLIC_URL`, so they work only when the engine is online.

Use one mailbox with one engine. If the engine on your computer and the one online read the same mailbox, both act on the same emails.

## 3. Put it online

Do the steps in this order. Nothing goes online by itself.

**Before you start:** the backend must be running, and at least one team member must be able to sign in.

1. **Save the code to GitHub.** Commit the changes, push the branch, and merge it when the team agrees.
2. **Create the engine on Render.** Choose **New**, then **Blueprint**, then this repository and branch. Render reads `render.yaml`.
3. **Fill in the values Render asks for.** `SUPABASE_PUBLISHABLE_KEY` and `GOOGLE_PLACES_KEY` are needed now. Leave the others empty until you have them.
4. **Check the price that Render shows, then create it.** It is a paid service with a 1 GB disk.
5. **Check the engine.** Open `https://<engine address>/health`. It must say `{"ok":true}`. Then open `https://<engine address>/searches`. It must say "Sign in", because you have no login there.
6. **Compare the address.** If it is not `https://metalit-engine.onrender.com`, change that address in `web/vercel.json` and push again. Otherwise the browser blocks Research.
7. **Set up the website on Vercel.** Choose `web` as the root directory. Add these values for Production:

| Name | Value |
|---|---|
| `VITE_SHOW_ALL_PAGES` | `false` |
| `VITE_ALLOW_WRITES` | `false` |
| `VITE_API_URL` | `https://metalitos.onrender.com/api/v1` |
| `VITE_SUPABASE_URL` | The same as in `web/.env` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | The same as in `web/.env` |
| `VITE_ENGINE_URL` | The engine address, starting with `https://` and with no `/` at the end |

8. **Deploy the website**, and open `https://metalit-sales.vercel.app`. The backend accepts only this address until step 11. A Vercel preview address cannot sign in or search.
9. **Test it.** Sign in, open Properties, and run one small Research search. This search uses your Google limit.
10. **Test the storage.** In Render, choose **Manual Deploy**. When it is ready, the search must still be there.
11. **Add the address `admin.metalit.in`.** In Vercel, open the project's **Domains** and add it. Vercel shows one DNS record. The person who owns `metalit.in` adds that record. Then ask Shreyash to allow `https://admin.metalit.in` in the backend, and in Supabase under **Authentication, URL Configuration**. Without this, sign in does not work at the new address.

**Storage.** Results, the queue and the daily limits are in one file, `/var/data/engine.db`, on the Render disk. Without a disk, Render deletes the file at every restart. A disk needs a paid plan and exactly one copy of the engine, so keep one instance and one worker. The engine stops for a short time at each new version. A search that is running then ends early and keeps what it found. Waiting searches continue.

**If something goes wrong**, open the last good version in Vercel or Render and choose rollback. The disk is not changed by this.

## 4. Test and build

```bash
cd web && npm run typecheck && npm test && npm run build
cd engine && pip install -r requirements-dev.txt && python -m pytest
```

## Problems

| You see | Do this |
|---|---|
| "The research engine did not answer" | On your computer: start the engine on port 8000. Online: check that it runs in Render, that `ALLOWED_ORIGINS` is the website address, and that `web/vercel.json` has the engine address |
| "not set up" in Research | Add the three login lines to `engine/.env` (see part 2) and restart the engine |
| "Your login has ended" | Sign in again |
| "GOOGLE_PLACES_KEY is missing" | Add the key to `engine/.env` and restart the engine |
| "Event and magazine search is not switched on yet" | Add `BRAVE_SEARCH_KEY` to `engine/.env` and restart. Hotel search works without it |
| "Not every city was searched" | Google stopped answering or today's limit ended. The finished results are kept |
| "Port 5173 is already in use" | Close the other terminal that runs the website |
| The page is empty | Use `http://localhost:5173`, not the computer's network address |

## Safety

- Keys belong only in `engine/.env`. Everything in `web/.env` is visible in the browser.
- The engine asks Supabase and the backend about each user. Only active team members can use it. It never saves or logs the login token.
- Everyone in the team can see all searches. Only the person who started a search, or an admin, can stop it.
- The simulated login is not security. Do not put this website online with real customer data before the backend is connected.
