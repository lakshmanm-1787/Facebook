# SocialConnect — Supabase Full-Stack Project

This project is based on your uploaded SocialConnect interface and its 10 campus-social modules. The frontend is HTML, Tailwind CSS and JavaScript. Supabase provides authentication, PostgreSQL database, Row Level Security and media storage.

## Folder structure

```text
SocialConnect-Supabase/
├── index.html
├── js/
│   ├── supabase.js
│   └── app.js
├── supabase/
│   └── schema.sql
└── README.md
```

## 1. Create the Supabase backend

1. Visit https://supabase.com and create a new project.
2. Wait until the database is ready.
3. Open **SQL Editor → New query**.
4. Open `supabase/schema.sql`, copy all SQL and run it.
5. Open **Project Settings → API**.
6. Copy the **Project URL** and **anon/public key**.

## 2. Connect the frontend

Open `js/supabase.js` and replace:

```js
const SUPABASE_URL = "YOUR_SUPABASE_PROJECT_URL";
const SUPABASE_ANON_KEY = "YOUR_SUPABASE_ANON_PUBLIC_KEY";
```

with your own project URL and anon/public key.

**Important:** Never paste the `service_role` key into frontend JavaScript. It bypasses Row Level Security and must remain secret.

## 3. Run the website

Do not open `index.html` by double-clicking if your browser blocks local module/network behavior. Use VS Code:

1. Install the **Live Server** extension.
2. Open the project folder in VS Code.
3. Right-click `index.html`.
4. Choose **Open with Live Server**.
5. Register a new account using the Sign Up tab.

You can also deploy the folder to Netlify, Vercel static hosting, or GitHub Pages.

## 4. Configure email confirmation

For a quick classroom test, open **Supabase → Authentication → Providers → Email**. You may turn off email confirmation during local testing. For a real deployment, keep confirmation enabled and configure the Site URL and Redirect URLs in **Authentication → URL Configuration**.

## Features connected

- Supabase email/password sign-up, login and logout
- Profiles stored in PostgreSQL
- News feed: create posts, display posts, upload photos
- Post likes and comments
- Reels: upload MP4/WebM video and play with native video controls
- Friend requests and accept flow
- Groups: create and join
- Events: create and RSVP
- Saved posts
- Notifications list and mark-read
- Direct messaging between signed-in users
- Search profiles and post text
- Responsive desktop/mobile layout
- RLS policies for database access and private user-folder uploads

## Notes / next steps

- The anon key is designed for browser use only when RLS is enabled. Keep RLS enabled.
- This starter does not include an admin dashboard, push notifications, or automatic notification triggers. These can be added later with Supabase Edge Functions or database triggers.
- Reels upload and playback are implemented. Reel-specific likes/comments are not included in this starter's schema.
- Messages are private to their sender and receiver according to RLS. For live chat updates, add a Supabase Realtime subscription to the `messages` table.
- To enable production-quality messaging and notifications, add moderation, rate limits, email verification, and abuse reporting.
