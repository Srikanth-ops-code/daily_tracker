# Daily Performance Tracker (HTML, CSS & JavaScript)

This is the Flask app rebuilt as a plain **HTML + CSS + JavaScript** website.
It has no Python and no server code of its own, so it runs on **Netlify** (or any static host).
Logins and data are stored in **Supabase**, a free hosted database that doesn't need a credit card.

```
index.html            the single page that loads the app
css/style.css         the same dark-blue theme as before
js/config.js          <- you paste your Supabase URL + key here
js/app.js             sign-in, layout, page routing
js/admin.js           user management, KPI targets, week-off roster
js/agent.js           agent dashboard, calendar, week-offs, error records
js/tl.js              team overview, agent detail, error-spreadsheet import
js/kpi.js             KPI maths (same formulas as the Flask app)
js/importer.js        reads .xlsx / .xls / .xlsm / .csv / .docx / Google Sheets in the browser
supabase/01_schema.sql      database tables + security rules (run once)
supabase/02_create_admin.sql creates your first admin login (run once)
netlify.toml          Netlify settings
```

---

## Step 1 – Create the Supabase database (about 5 minutes)

1. Go to **https://supabase.com**, sign up with GitHub or email, and click **New project**.
   Pick a name, set a database password, and choose the region closest to you (e.g. Mumbai).
2. When the project is ready, open **SQL Editor → New query**.
3. Open `supabase/01_schema.sql`, copy everything, paste it in, and click **Run**.
   You should see "Success. No rows returned".
4. Open `supabase/02_create_admin.sql`. Replace `PUT-A-STRONG-PASSWORD-HERE` with your own
   strong password, paste it into a new query, and click **Run**.
5. Go to **Authentication → Sign In / Providers** (called "Providers" or "Auth settings" in some
   versions) and turn **off** "Allow new users to sign up". Only the admin should create accounts.

## Step 2 – Connect the website to Supabase

1. In Supabase, click **Connect** (top of the page) or open **Project Settings → API**.
2. Copy the **Project URL** and the **anon public** key (newer projects call it the **publishable** key).
3. Paste both into `js/config.js`:

```js
export const SUPABASE_URL = 'https://abcdefgh.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOi...';   // or sb_publishable_...
```

Never paste the **service_role** / **secret** key anywhere in this project.

## Step 3 – Put it on Netlify

**Easiest (no GitHub):** go to **https://app.netlify.com/drop** and drag the whole project folder
onto the page. You get a link like `https://your-site.netlify.app` within seconds.

**With GitHub (auto-updates on every push):** push this folder to a GitHub repo, then in Netlify choose
**Add new site → Import an existing project**, pick the repo, leave the build command empty and set the
publish directory to `.` (the `netlify.toml` already does this), then click **Deploy**.

Sign in with username **admin** and the password you set in Step 1.

## Testing on your own computer

The JavaScript uses modules, so double-clicking `index.html` won't work. Start a small local server
in the project folder instead:

```
python -m http.server 8000
```

Then open http://localhost:8000. (VS Code's "Live Server" extension also works.)

---

## What's the same as the Flask version

- Three roles (Admin, Team Lead, Agent) with the same pages and permissions.
- Admin: create users, edit name/username/role/Team Lead, reset passwords, activate/deactivate,
  monthly KPI targets, week-off roster.
- Agent: dashboard with Day/Week/Month/Custom filter, KPI cards, charts, daily calendar entry,
  week-off/leave dates, imported error records.
- Team Lead: team scorecard and charts, agent detail, entering/updating an agent's numbers,
  change history (audit trail), Excel export, error-spreadsheet import (.xlsx, .xls, .xlsm, .csv, .docx,
  Google Sheets link) with the same column rules.
- The same KPI formulas: averages are divided by working days, which means dates with an entry
  minus the dates the agent marked as Week-off or Leave.

## What changed

- **Forgot password / OTP emails were removed.** Sending email needs server code. Users now ask the
  admin, who can reset any password from User management. (This can be added back later with a small
  Supabase Edge Function.)
- **SharePoint links can't be imported directly.** Browsers block downloading SharePoint files from another site.
  Download the file and upload it instead. Google Sheets links still work if the sheet is shared as
  "Anyone with the link – Viewer".
- **Usernames** can only use letters, numbers, dot, dash and underscore (Emp IDs like `EMP001` are fine),
  and they're not case-sensitive (`emp001` and `EMP001` count as the same username).
- **Existing data isn't copied over.** Users and entries from the old `tracker.db` / PostgreSQL need to be
  re-created. Old passwords can't be moved because they were stored in a different format.
- The "today" check for future dates uses India time. To change it, edit `app_private.app_today()` in
  `01_schema.sql`.

## How the security works

The website only holds the public anon key. Every table in Supabase has Row Level Security switched on:

- Agents can only read their own entries, week-offs and errors.
- Team Leads can only read their own agents' data.
- Only admins can see and manage all users.
- Anonymous visitors can't read anything.
- All changes (saving entries, imports, user management) go through database functions that check the
  user's role and validate the numbers, so editing the JavaScript in the browser can't get around the rules.
- Deactivated users are blocked from signing in and lose access to all data immediately.

## Troubleshooting

- **"Almost there" page:** `js/config.js` still has the placeholder values.
- **"Incorrect username or password" for admin:** check that `02_create_admin.sql` ran without errors,
  and that `LOGIN_EMAIL_DOMAIN` in `js/config.js` matches `app_private.login_domain()` in the SQL.
- **"Could not find the function …" or permission errors:** run `01_schema.sql` again (it's safe to re-run),
  and in Supabase check **Project Settings → Data API** that the API is enabled and the `public` schema is exposed.
- **Charts or Excel export don't work:** they load from a CDN, so you need an internet connection.
