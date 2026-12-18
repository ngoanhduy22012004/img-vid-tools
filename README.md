This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Configuration note

If you update @ffmpeg/core-mt to a new version, please download the new ffmpeg files in public/ffmpeg/ folder to sync with node_modules

## Crawl to Excel (`/crawl-to-excel`)

Crawls a URL and its same-origin pages with a headless browser, then exports tables, text, links, images and JSON API rows to `.xlsx`. You can preview each sheet before downloading.

### Setup

1. Redis 6.2+ (7 recommended). It runs the BullMQ job queue, the shared per-domain rate limiter, the circuit breaker and the API rate limits:
   `docker run -d -p 6379:6379 redis:7`
2. Chromium for Playwright: `npx playwright install chromium`
3. In `.env.local` (see `.env.local.example`):
   - `REDIS_URL`
   - `CRAWLER_WORKER_ENABLED=true` (runs the worker inside the Next server process)
   - `CRAWLER_DATA_DIR`
   - Authentication (optional):
     - **`CRAWLER_AUTH_URL` unset** (single-user mode): no bearer token is needed, and every request acts as one local admin. Use this only on a private machine: anyone who can reach the server gets full crawler access, including unmasked exports.
     - **`CRAWLER_AUTH_URL` set**: the backend "who am I" endpoint that validates the bearer token saved in Data Import → Settings. Optional: `CRAWLER_AUTH_USER_ID_FIELD`, `CRAWLER_AUTH_ROLE_FIELD`, `CRAWLER_ADMIN_ROLES`.
4. Node 18 is supported. That is why `playwright` is pinned to `~1.61` and `ioredis` to v5; newer majors need Node 20.

The worker is loaded once through `instrumentation.ts`, so **restart `npm run dev` after changing anything under `lib/crawler/`**. Hot reload only reaches pages and API routes.

### Flow

Discovery → Preparation → Extraction → Processing → Storage → Monitoring.

1. **Discover** checks the URL: SSRF guard, `robots.txt`, sitemap, static vs JS rendering, and login/CAPTCHA/paywall signals.
   - A blocked or unverifiable site cannot be started (for example, robots.txt returning 5xx fails closed).
2. **Configure** chooses what to crawl and sets limits within hard caps (pages, depth, duration, delay, concurrency). Starting requires confirming you are allowed to collect the data.
   - **This site only**: the start host.
   - **Whole domain**: the domain (default: the start host's registrable domain, e.g. `www.example.com` → `example.com`) and all its subdomains. Public suffixes such as `co.uk` or `github.io` are refused.
   - **Protocols**: HTTPS only, HTTP only, or both (both = each page crawled once, whichever scheme is found first).
   - Discover also accepts a bare domain (`example.com` → `https://example.com/`).
3. **Run** shows live progress, with Pause / Resume / Stop.
   - Jobs survive restarts: lease takeover and resume from the frontier checkpoint.
4. **Preview & export**: per-sheet preview, then a streamed export.
   - The workbook is checked for integrity (zip CRCs, sheet names, row counts) before it can be downloaded.

### Rules the crawler enforces

- **Compliance:**
  - Follows `robots.txt` and its crawl-delay; a 401/403 on robots.txt means disallow all.
  - Never bypasses logins, CAPTCHAs or paywalls. Repeated restrictions put the job in `needs_operator`.
- **Politeness:**
  - A global per-domain delay and concurrency limit, shared across all jobs.
  - `Retry-After` always wins, and request frequency never increases after 429/503.
  - Exponential backoff with jitter, bounded retries, and a per-domain circuit breaker.
- **Scope:**
  - The start host (plus an optional path prefix), or the whole domain with its subdomains; only the chosen protocols and the default (or start) port.
  - Whole-domain crawls: every host gets its own robots.txt check, crawl-delay, rate limit and circuit breaker. A subdomain whose robots.txt is unreadable or restricted, that keeps failing or rate-limiting, shows logins/CAPTCHAs, or resolves to a private IP is excluded for that run (logged and audited); the crawl continues on the other hosts. The start host keeps the stricter job-level pause.
  - Subdomains are found only through links and sitemaps (never by DNS guessing); at most 100 hosts per job.
  - URL normalisation, trap detection, and caps on pages, depth, frontier size and duration.
- **SSRF:**
  - Every destination IP is validated and pinned, including after redirects and for subresources.
  - Private, loopback, link-local, CGNAT and metadata ranges are blocked, and IPv4-mapped/alternate IP forms are normalised.
  - Chromium cannot resolve hosts itself: all of its traffic goes through the guarded fetcher.
  - Downloads, service workers and WebSockets are disabled; media and fonts are blocked.
- **Data:**
  - Raw pages are stored apart from processed records.
  - Invalid records are quarantined (Rejected sheet), never dropped.
  - Each job gets a per-type quality report.
  - Emails, phones, cards and IBANs are masked. Unmasked export is admin-only and audited.
- **Storage:**
  - Writes are idempotent, and a page is marked processed only after its records are persisted.
  - Retention: raw 7 d, records 90 d, logs 30 d, exports 7 d.
  - Deleting a job cascades to all its data and files, and the deletion itself is audited.
- **API:**
  - Bearer-token auth plus ownership checks (other users get 404), when `CRAWLER_AUTH_URL` is set.
  - Strict schemas, a 16 KB body cap and rate limits.
  - Idempotency keys on Start / actions / exports.
- **Limits:** up to 5,000 pages, depth 50 ("no limit"), 12 hours per job.
- **Export:**
  - Caps: 1,000,000 rows, 50 worksheets (extra tables go to "More tables"), 200 MB. A sheet over 500,000 rows continues in "Links (2)" and so on.
  - Pages and Errors sheets have a Host column; the Summary sheet lists every host visited.
  - Formula-injection guard on every cell.
  - Every row carries its source URL and fetch time.

Network-level egress rules (a firewall in front of the server) are recommended in production, alongside the in-app SSRF guard.
