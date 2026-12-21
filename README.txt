# SoftCore root-directory deployment bundle (no public folder)

All supplied application files are placed directly in the project root.
There is no `public/` directory.

## Merge into your existing project

Copy these files into the repository root:
- server.js
- package.json
- admin.html
- admin.js

Keep your existing root-level:
- index.html
- styles.css
- assets/ (including assets/softcore-logo.png)

The server serves static files from the project root, with automatic directory
index serving disabled. `/` serves `index.html` and `/admin` serves `admin.html`.

Do not overwrite your existing index.html, styles.css, or assets.

## Render

- Root Directory: repository/project root (blank if repository root)
- Build Command: npm install
- Start Command: npm start
- Node.js: 18 or newer

Environment variables:
- ADMIN_PASSWORD (required)
- DATABASE_URL (required for inquiry storage)
- PGSSL=true if your PostgreSQL provider requires SSL
- GEMINI_API_KEY (optional)
- CHATBOT_ENABLED=true (optional; defaults to enabled)

## Operational notes

Admin sessions and chatbot enabled state are stored in server memory. Sessions
last 8 hours and are cleared on restart; chatbot state resets to the
CHATBOT_ENABLED environment setting. This is a single-instance, in-memory setup.


## Website images and chatbot

Keep the existing `assets/` directory at the project root. For example,
`/assets/softcore-logo.png` must exist as `assets/softcore-logo.png`.
Do not rename or move image files when merging this bundle.

If the chatbot keeps giving generic replies, the server is using its local
fallback responder. Add a valid `GEMINI_API_KEY` in Render > Environment and
redeploy/restart the service to enable Gemini responses. Without that key,
the fallback now recognizes common service, automation and coffee-shop-system
questions, but it is not a full generative AI model.
