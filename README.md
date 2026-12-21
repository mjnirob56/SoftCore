# SoftCore Limited — Official Studio Website

A separate company website for SoftCore Limited. GlowStrike is presented as one portfolio product and remains hosted independently at https://glowstrike.onrender.com/.

## Features
- Responsive minimal corporate design
- Portfolio, services, founder/team, contact and project inquiry form
- Express API with PostgreSQL storage for inquiries
- Private `/admin` dashboard to review inquiries, update statuses and enable/disable visitor chatbot
- Basic security headers, rate limits, input validation and honeypot field
- Render deployment configuration (`render.yaml`)

## Deploy to Render
1. Upload this folder's contents to a **new GitHub repository** (do not overwrite the Glowstrike repository).
2. In Render, choose **New → Blueprint** and connect the new repository, or create a Web Service with `npm install` as the build command and `npm start` as the start command.
3. Create a PostgreSQL database with a managed provider and copy its connection string into the web service as `DATABASE_URL`. Set `PGSSL=true` if the provider requires SSL.
4. Add `ADMIN_PASSWORD` as a secret environment variable. Use a long, unique password. Never put it in GitHub or this README.
5. Set `SITE_URL` to the deployed URL if desired. Deploy.
6. Open `/admin` on the deployed site to manage project inquiries and toggle the visitor chatbot.
7. Optional: create a Gemini API key in Google AI Studio and add it to Render as `GEMINI_API_KEY`. The key is used only by the server and is never sent to visitors. Gemini API free-tier availability, quotas and model access can change; check Google AI Studio terms and limits. Without a key, the chat falls back to built-in bilingual FAQ/project guidance (not generative AI).

**Important:** The inquiry form requires PostgreSQL. If `DATABASE_URL` is missing, the site still loads, but the form returns a setup message rather than pretending an inquiry was saved. Render's local filesystem is ephemeral, so do not use a local JSON file as the permanent order database.

## SoftCore AI chatbot
- Floating visitor chat supports Bangla, Banglish and English.
- Uses Gemini Flash through a server-side API key when configured; requests are rate-limited and limited to 1,500 characters.
- Without a key, a basic built-in bilingual helper provides portfolio, services, contact and project-form guidance. This fallback is not a generative AI model.
- Admin can enable/disable the visitor chatbot at `/admin`. The toggle is in-memory and resets to `CHATBOT_ENABLED` after a server restart/redeploy.
- Never commit `GEMINI_API_KEY` to GitHub or place it in browser JavaScript.

## Local development
```bash
npm install
cp .env.example .env
# Fill DATABASE_URL and ADMIN_PASSWORD in .env
npm start
```
Then open `http://localhost:10000`.

## Brand details
- Company: SoftCore Limited
- Founder / Project Lead: NH Nirob
- Development team: NH Nirob And Team
- Email: limited.softcore@gmail.com
- Facebook: https://www.facebook.com/profile.php?id=61597624001604
- Featured product: GlowStrike — https://glowstrike.onrender.com/

## Notes
- The site does not claim to have a registered company address, phone number, client testimonials, or completed client projects; add verified information when available.
- Admin authentication uses an in-memory session store; deployments/restarts sign out admins. For a larger production operation, use a persistent session store and add email notifications / role-based accounts.
