import "dotenv/config";
import express from "express";
import helmet from "helmet";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "https://cdnjs.cloudflare.com", "https://unpkg.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      connectSrc: ["'self'", "https://api.anthropic.com", "https://api.apify.com"],
      imgSrc: ["'self'", "data:", "https:"]
    }
  }
}));
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

const jsonError = (res, status, message) => res.status(status).json({ error: message });

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
    jobsConfigured: Boolean(process.env.APIFY_API_TOKEN && process.env.APIFY_TASK_ID)
  });
});

app.post("/api/analyze", async (req, res) => {
  const { resumeText, jobDescription = "" } = req.body || {};
  if (!process.env.ANTHROPIC_API_KEY) return jsonError(res, 503, "Claude is not configured. Add ANTHROPIC_API_KEY to your .env file.");
  if (typeof resumeText !== "string" || resumeText.trim().length < 80) {
    return jsonError(res, 400, "Please provide a resume with at least 80 characters.");
  }
  if (resumeText.length > 30000 || String(jobDescription).length > 15000) {
    return jsonError(res, 413, "The resume or job description is too long. Please shorten it and try again.");
  }

  const system = `You are an expert, fair-minded career coach and ATS resume analyst.
Analyze only the information provided. Never invent qualifications, employers, dates, certifications or achievements.
Return valid JSON only, without markdown fences, using exactly this schema:
{
 "matchScore": number,
 "bestFitRole": string,
 "summary": string,
 "strengths": [string],
 "matchedSkills": [string],
 "missingSkills": [string],
 "improvements": [{"title": string, "detail": string, "priority": "High"|"Medium"|"Low"}],
 "keywords": [string],
 "experienceLevel": string
}
Rules:
- matchScore is 0-100. If no job description is provided, estimate general resume readiness and clearly say so in summary.
- Missing skills means skills or evidence missing relative to the supplied job description; do not imply the candidate lacks them absolutely.
- Give up to 3 specific, actionable improvements.
- Keep each list concise and practical.`;

  const user = `RESUME:
${resumeText.trim()}

JOB DESCRIPTION (may be empty):
${String(jobDescription).trim() || "Not provided. Assess general resume readiness."}`;

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: process.env.CLAUDE_MODEL || "claude-sonnet-4-5",
        max_tokens: 1800,
        temperature: 0.2,
        system,
        messages: [{ role: "user", content: user }]
      })
    });

    const payload = await response.json();
    if (!response.ok) {
      const message = payload?.error?.message || "Claude API request failed.";
      return jsonError(res, response.status, message);
    }

    const raw = (payload.content || []).filter(x => x.type === "text").map(x => x.text).join("\n");
    const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    let analysis;
    try { analysis = JSON.parse(cleaned); }
    catch { return jsonError(res, 502, "Claude returned an unreadable analysis. Please try again."); }

    analysis.matchScore = Math.max(0, Math.min(100, Number(analysis.matchScore) || 0));
    analysis.strengths = Array.isArray(analysis.strengths) ? analysis.strengths : [];
    analysis.matchedSkills = Array.isArray(analysis.matchedSkills) ? analysis.matchedSkills : [];
    analysis.missingSkills = Array.isArray(analysis.missingSkills) ? analysis.missingSkills : [];
    analysis.improvements = Array.isArray(analysis.improvements) ? analysis.improvements.slice(0, 3) : [];
    analysis.keywords = Array.isArray(analysis.keywords) ? analysis.keywords : [];
    return res.json(analysis);
  } catch (error) {
    console.error("Analysis error:", error);
    return jsonError(res, 500, "Unable to reach Claude right now. Check your connection and server logs.");
  }
});

function fillTemplate(template, values) {
  return template.replace(/\{\{(query|location|limit)\}\}/g, (_match, key) => {
    if (key === "limit") return String(values.limit);
    return JSON.stringify(values[key]).slice(1, -1);
  });
}

function normalizeJob(item, index) {
  const pick = (...keys) => {
    for (const key of keys) {
      const value = key.split(".").reduce((obj, part) => obj?.[part], item);
      if (value !== undefined && value !== null && String(value).trim()) return value;
    }
    return "";
  };
  const title = pick("title", "jobTitle", "position", "name", "role") || "Untitled role";
  const company = pick("company", "companyName", "employer", "organization") || "Company not listed";
  const location = pick("location", "jobLocation", "city", "formattedLocation") || "Location not listed";
  const rawUrl = pick("url", "jobUrl", "link", "applyUrl", "applicationUrl");
  let url = "";
  try { const parsed = new URL(String(rawUrl)); if (["http:", "https:"].includes(parsed.protocol)) url = parsed.toString(); } catch { /* Ignore malformed or unsafe listing URLs. */ }
  const description = pick("description", "jobDescription", "snippet", "summary");
  const postedAt = pick("postedAt", "date", "datePosted", "publishedAt", "postedDate");
  const salary = pick("salary", "salaryRange", "compensation");
  const id = String(pick("id", "jobId", "urn") || `${title}-${company}-${index}`).slice(0, 220);
  return { id, title: String(title), company: String(company), location: String(location),
    url: String(url || ""), description: String(description || "").slice(0, 900),
    postedAt: String(postedAt || ""), salary: String(salary || "") };
}

app.post("/api/jobs", async (req, res) => {
  const { query, location = "", limit = 20 } = req.body || {};
  if (!process.env.APIFY_API_TOKEN || !process.env.APIFY_TASK_ID) {
    return jsonError(res, 503, "Job search is not configured. Add APIFY_API_TOKEN and APIFY_TASK_ID to .env.");
  }
  if (typeof query !== "string" || query.trim().length < 2) return jsonError(res, 400, "Enter a job role to search.");
  if (query.length > 120 || String(location).length > 120) return jsonError(res, 400, "Search text is too long.");

  try {
    const template = process.env.APIFY_INPUT_TEMPLATE || '{"searchQuery":"{{query}}","location":"{{location}}","maxItems":{{limit}}}';
    let actorInput;
    try { actorInput = JSON.parse(fillTemplate(template, { query: query.trim(), location: String(location).trim(), limit: Math.max(1, Math.min(30, Number(limit) || 20)) })); }
    catch { return jsonError(res, 500, "APIFY_INPUT_TEMPLATE is not valid JSON. Check .env."); }

    const endpoint = `https://api.apify.com/v2/actor-tasks/${encodeURIComponent(process.env.APIFY_TASK_ID)}/run-sync-get-dataset-items?format=json&clean=true&limit=${Math.max(1, Math.min(30, Number(limit) || 20))}`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", "authorization": `Bearer ${process.env.APIFY_API_TOKEN}` },
      body: JSON.stringify(actorInput),
      signal: AbortSignal.timeout(300000)
    });
    const data = await response.json();
    if (!response.ok) {
      const message = data?.error?.message || "Apify job search failed. Check your task ID and input template.";
      return jsonError(res, response.status, message);
    }
    const jobs = (Array.isArray(data) ? data : []).map(normalizeJob);
    return res.json({ jobs, fetchedAt: new Date().toISOString(), count: jobs.length });
  } catch (error) {
    console.error("Job search error:", error);
    return jsonError(res, 500, error.name === "TimeoutError" ? "The job search timed out. Try again." : "Unable to complete job search.");
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, () => {
  console.log(`Resume Match Analyzer running at http://localhost:${PORT}`);
});
