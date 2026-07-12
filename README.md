# S3 File Share

A web application for browsing and managing objects in an Amazon S3 bucket. It
presents a folder structure that mirrors the bucket: click a folder to see the
objects at that path, upload files into the current folder, and download, move,
or delete objects.

- **Runtime:** Node.js + Express, packaged for **AWS Lambda** (behind an API
  Gateway HTTP API).
- **Storage:** AWS S3. File transfers use **presigned URLs** so uploads and
  downloads go directly between the browser and S3.
- **Auth:** **Google account** sign-in (OAuth 2.0 authorization-code flow) with
  a signed-JWT session cookie. Optionally restricted to a Workspace domain or an
  email allow-list.
- **Infrastructure:** **Terraform** (Lambda, API Gateway, IAM, S3 + CORS).

## How it works

| Action          | Flow |
|-----------------|------|
| Browse a folder | `GET /api/list?prefix=…` runs `ListObjectsV2` with `Delimiter=/`. `CommonPrefixes` become folders, `Contents` become files. |
| Upload          | Browser asks `POST /api/presign-upload`, then `PUT`s the file straight to S3 at `currentPrefix + filename`. |
| Download        | Browser asks `GET /api/presign-download`, then follows the presigned URL. |
| Delete          | `DELETE /api/object?key=…` → `DeleteObject`. |
| Move / rename   | `POST /api/move` → `CopyObject` then `DeleteObject`. |
| New folder      | `POST /api/folder` writes a zero-byte `folder/` placeholder. |

## Project layout

The server is written in **TypeScript** (compiled to JavaScript for Lambda by
`tsc`); the browser client under `public/` is plain JavaScript.

```
FileShare/
├── lambda.ts              # Lambda handler (wraps Express via serverless-http)
├── local.ts               # Local dev server (npm start -> tsx)
├── tsconfig.json          # TypeScript compiler config (server)
├── src/
│   ├── app.ts             # Express app + routes wiring
│   ├── auth.ts            # Google OAuth + session cookie logic
│   ├── config.ts          # Environment-driven configuration
│   ├── s3.ts              # S3 operations (list/presign/delete/move/folder)
│   ├── routes/
│   │   ├── authRoutes.ts  # /auth/google, /auth/google/callback, /auth/logout
│   │   └── apiRoutes.ts   # /api/* JSON endpoints
│   ├── types/             # Ambient type declarations (e.g. req.user)
│   └── views/             # EJS server-rendered pages (login, index)
├── public/                # Client JS + CSS (plain JS, served at /static)
├── scripts/build.js       # Compiles TS + assembles build/lambda for Terraform
└── terraform/             # Lambda + API Gateway + IAM + S3 infrastructure
```

## Prerequisites

- Node.js 18+
- An AWS account with credentials configured locally (`aws configure` / SSO)
- Terraform 1.3+
- A Google Cloud project with an OAuth 2.0 **Web application** client

## Scripts

| Command | What it does |
|---------|--------------|
| `npm start` | Run the server locally via `tsx` (no compile step needed). |
| `npm run dev` | Same, with watch/reload on file changes. |
| `npm run typecheck` | Type-check with `tsc --noEmit` (no output). |
| `npm run build` | Compile TS to `dist/`, then assemble `build/lambda` for deploy. |

## 1. Configure Google OAuth

1. In the [Google Cloud Console](https://console.cloud.google.com/) → **APIs &
   Services → Credentials**, create an **OAuth client ID** of type **Web
   application**.
2. Under **Authorized redirect URIs**, add:
   - Local dev: `http://localhost:3000/auth/google/callback`
   - Deployed: the `oauth_redirect_uri` Terraform output (added after the first
     `terraform apply`).
3. Note the **Client ID** and **Client secret**.

## 2. Run locally

```bash
npm install
cp .env.example .env      # then edit values
npm start                 # http://localhost:3000
```

Local AWS access uses your default credential chain; make sure your credentials
can access the bucket named in `S3_BUCKET`.

## 3. Deploy to AWS

```bash
# 1. Build the Lambda bundle (installs production deps into build/lambda)
npm install
npm run build

# 2. Provision infrastructure
cd terraform
cp terraform.tfvars.example terraform.tfvars   # then edit values
terraform init
terraform apply
```

After `apply`, Terraform prints:

- `app_url` — open this in a browser.
- `oauth_redirect_uri` — **add this to your Google OAuth client's Authorized
  redirect URIs**, otherwise sign-in will be rejected by Google.

Re-run `npm run build && terraform apply` to ship code changes (the Lambda is
re-zipped and its `source_code_hash` changes, triggering an update).

## Custom domain (optional)

Set `custom_domain`, `certificate_arn`, and (optionally) `route53_zone_name` in
`terraform.tfvars`. Terraform then creates an API Gateway custom domain, an API
mapping to the `$default` stage, and Route 53 A/AAAA alias records, and points
`BASE_URL` at the domain. The ACM certificate must already exist **in the same
region as the API** and cover the domain.

After `apply`, update the Google OAuth client's Authorized redirect URIs with
the new `oauth_redirect_uri` output (e.g.
`https://fileshare.yallambee.net/auth/google/callback`). Leave `custom_domain`
empty to fall back to the default API Gateway URL.

## Configuration reference

| Env var (Lambda) / tfvar         | Purpose |
|----------------------------------|---------|
| `S3_BUCKET` / `bucket_name`      | Bucket the app manages. |
| `create_bucket`                  | Create the bucket (with CORS) or use an existing one. |
| `GOOGLE_CLIENT_ID` / `_SECRET`   | Google OAuth credentials. |
| `SESSION_SECRET`                 | Signs the session cookie — use a long random value. |
| `ALLOWED_DOMAIN`                 | Restrict sign-in to one Workspace hosted domain. |
| `ALLOWED_EMAILS`                 | Comma-separated email allow-list. |
| `custom_domain`                  | Optional custom domain (e.g. `fileshare.yallambee.net`). Enables the domain block. |
| `certificate_arn`                | ACM cert ARN (same region as the API) covering the custom domain. Required when `custom_domain` is set. |
| `route53_zone_name`              | Hosted zone that owns the domain. Derived from `custom_domain` if left blank. |
| `BASE_URL`                       | Public app URL (set automatically by Terraform — uses the custom domain when configured). |
| `PRESIGN_EXPIRY_SECONDS`         | Lifetime of presigned URLs (default 900). |
| `SESSION_TTL_SECONDS`            | Session lifetime (default 12h). |

## Notes & security

- If `create_bucket = false`, the existing bucket must have a CORS rule allowing
  `GET`/`PUT`/`HEAD` from the app origin so browser presigned transfers work.
- The bucket is kept fully private (public access blocked); all access is via
  short-lived presigned URLs minted by the authenticated Lambda.
- Object keys are validated server-side to reject path traversal (`..`),
  absolute paths, and over-long keys.
- For production, consider a custom domain + ACM cert on the API Gateway, and
  storing `SESSION_SECRET` / Google secret in AWS Secrets Manager or SSM.
```
