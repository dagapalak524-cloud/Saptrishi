# SAPTRISHI — Full-stack website

Bilingual (Hindi/English) Vedic services website for Krishna Bhatt, with enquiry form and protected admin dashboard.

## Run locally (no PostgreSQL needed)

1. Install Node.js 20 or newer.
2. Extract this ZIP and open the `saptrishi-website` folder in VS Code.
3. In the VS Code terminal run:
   ```bash
   npm install
   cp .env.example .env
   npm run dev
   ```
   On Windows PowerShell, use `Copy-Item .env.example .env` instead of `cp`.
4. Open **http://localhost:3000**. Do not open `index.html` directly or use VS Code Live Server; the form must be served by this Node backend.
5. Check **http://localhost:3000/api/health**. Local mode should report `storage: local-json`.
6. Admin dashboard: **http://localhost:3000/admin**.

### Local admin login (change before use)
- Email: `admin@saptrishi.local`
- Password: `ChangeThisToAStrongUniquePassword`

Set your own `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and a random `JWT_SECRET` in `.env`. Local enquiries are saved in `data/local-store.json`.

## Production deployment

For production, use a managed PostgreSQL database and set `DATABASE_URL`, `JWT_SECRET` (32+ random characters), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `PGSSL=true` where TLS is required. The server automatically creates the required tables and first admin user. Deploy this folder as a Node 20+ web service with `npm install` and `npm start`.

Do not commit `.env` or `data/`. Local JSON storage is for development only; hosted filesystems may be temporary. Use PostgreSQL for live bookings.

## Included
- Responsive bilingual website and original photos
- Enquiry API with validation and rate limiting
- Admin login, enquiry list/search/filter, and booking status updates
- PostgreSQL production mode; persistent JSON local-development mode

No payment gateway, automatic email/SMS notifications, or automatic booking confirmation is configured. Enquiries are requests; the practitioner confirms details manually.
