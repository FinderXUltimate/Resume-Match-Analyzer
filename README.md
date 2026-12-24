# Resume Match Analyzer

An AI-powered career workspace for resume analysis, job discovery and application tracking. Built with HTML, CSS, vanilla JavaScript and a small Node.js/Express API.

## Features

- Upload PDF, DOCX or TXT resumes, or paste resume text.
- Analyze a resume with Claude and receive a match score, best-fit role, strengths, matched skills, missing skills/evidence and up to three improvement ideas.
- Add a job description for a role-specific match analysis.
- Search job listings through an Apify Task using a role and location.
- Optional 10-minute refresh while the page remains open.
- Save jobs and move them through Saved → Applied → Interview.
- Local browser storage for saved listings and tracker state.
- Responsive dashboard UI.

## Architecture

The browser extracts text from the selected file using PDF.js or Mammoth. The text is sent to the Express server, which calls the Claude Messages API. Job searches are sent to the server, which runs your configured Apify Task and normalizes common job-result fields.

**API keys are server-side only.** Do not put Claude or Apify tokens in `public/app.js`, HTML, or any committed file.

> Job scraper Actors and Tasks have different input schemas. This project deliberately uses an Apify **Task ID** and a configurable JSON input template. Configure a task for your chosen job scraper and align `APIFY_INPUT_TEMPLATE` with that task's input schema.

## Requirements

- Node.js 20 or newer
- An Anthropic API key with API access
- An Apify account and API token
- An Apify Task based on a job listings scraper

## Run locally

1. Clone or download this repository.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Create your local environment file:

   ```bash
   cp .env.example .env
   ```

   On Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

4. Edit `.env` and set:
   - `ANTHROPIC_API_KEY`
   - `CLAUDE_MODEL` (a model available to your Anthropic account)
   - `APIFY_API_TOKEN`
   - `APIFY_TASK_ID`
   - `APIFY_INPUT_TEMPLATE` matching the input schema of your Apify Task

5. Start the server:

   ```bash
   npm run dev
   ```

6. Open [http://localhost:3000](http://localhost:3000).

For a normal run without automatic restart, use `npm start`.

## Configure Apify

1. Choose a job listings scraper Actor on Apify Store.
2. Create an Apify **Task** from that Actor and configure its input in Apify Console.
3. Copy the task ID into `APIFY_TASK_ID`.
4. Set `APIFY_INPUT_TEMPLATE` to valid JSON using the placeholders `{{query}}`, `{{location}}` and `{{limit}}`.

Example template (only if your Actor Task accepts these exact keys):

```env
APIFY_INPUT_TEMPLATE={"searchQuery":"{{query}}","location":"{{location}}","maxItems":{{limit}}}
```

Some Actors use different property names, such as `title`, `country`, `location`, `rows` or `maxResults`. Match the task's input schema exactly.

The server calls Apify's `run-sync-get-dataset-items` endpoint. The normalizer recognizes common output keys such as `title`, `jobTitle`, `position`, `company`, `companyName`, `location`, `url`, `jobUrl`, `description`, `postedAt` and `salary`. If your Actor returns different field names, update `normalizeJob()` in `server.js`.

## Configure Claude

Create an API key in the Anthropic Console and put it in `.env`. The default model is set by `CLAUDE_MODEL`; change it to a model ID enabled for your account. The browser never receives this key.

## Publish to GitHub

1. Create a new empty repository on GitHub.
2. Do **not** upload your real `.env` file. `.gitignore` excludes it.
3. From this project folder:

   ```bash
   git init
   git add .
   git commit -m "Initial commit: Resume Match Analyzer"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/resume-match-analyzer.git
   git push -u origin main
   ```

4. Add API keys as environment variables in your hosting provider when you deploy. Do not commit secrets.

## Deployment notes

Deploy the Node server to a platform that supports Node.js and outbound HTTPS requests. Configure the same environment variables in the platform dashboard. A static-only host such as GitHub Pages cannot run the Express API or safely hold API secrets.

## Privacy and security

- Resume text is sent to the configured Anthropic API for analysis.
- The app does not intentionally persist resume text on the server.
- Saved jobs and tracker statuses are stored in the browser's `localStorage` on that device.
- Location detection is optional and requires browser permission. The browser uses OpenStreetMap Nominatim reverse geocoding to turn coordinates into a readable location.
- Add authentication, rate limiting, request logging controls and a privacy policy before exposing a public multi-user deployment.
- This is a career-support tool, not a hiring decision system. AI match scores are estimates and should not be treated as objective measures of candidate quality.

## Suggested next steps

See the README roadmap below for ideas that can turn the prototype into a more complete career operating system.

## License

MIT. See [LICENSE](LICENSE).
