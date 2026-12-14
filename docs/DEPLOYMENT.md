# Deployment

## The site (GitHub Pages)

[sonne-systems-web](https://github.com/9aman-og/sonne-systems-web) is the production repository. GitHub Pages publishes the root of `main` at [sonnesystems.com](https://sonnesystems.com). The root `CNAME` contains `sonnesystems.com`. The [Pages address](https://9aman-og.github.io/sonne-systems-web/) redirects to the custom domain.

Check both the CI and Pages runs in [Actions](https://github.com/9aman-og/sonne-systems-web/actions) after a push. In [Pages settings](https://github.com/9aman-og/sonne-systems-web/settings/pages), confirm the custom domain and certificate status. Use the manual **Renew Pages certificate** workflow with **Read DNS and certificate state without changing Pages settings** selected for a read-only check. This option requires no additional secret.

### DNS

These are the origin records for a direct GitHub Pages configuration. A proxy can return different addresses to visitors.

| Type  | Name | Value              |
|-------|------|--------------------|
| A     | @    | 185.199.108.153    |
| A     | @    | 185.199.109.153    |
| A     | @    | 185.199.110.153    |
| A     | @    | 185.199.111.153    |
| CNAME | www  | 9aman-og.github.io |

A successful browser visit through Cloudflare confirms the public connection. GitHub manages a separate certificate for the origin. Check its state and expiry independently. See [GitHub's HTTPS troubleshooting guide](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https) if issuance fails. Keep the production domain attached during diagnosis.

After DNS propagates and GitHub issues the certificate, enforce HTTPS:

```powershell
& "C:\Program Files\GitHub CLI\gh.exe" api -X PUT repos/9aman-og/sonne-systems-web/pages -F https_enforced=true
```

### Checks after a deploy

```powershell
& "C:\Program Files\GitHub CLI\gh.exe" api repos/9aman-og/sonne-systems-web/pages --jq .status          # "built"
& "C:\Program Files\GitHub CLI\gh.exe" api repos/9aman-og/sonne-systems-web/pages/builds/latest --jq .status
```

## Manual renewal

The write mode of `scripts/renew_pages_certificate.py` can detach and reattach the domain and briefly interrupt service. It requires Pages write permission on the production repository. Confirm ownership and DNS configuration before using this mode. Never commit a token. The workflow uses the repository secret `SONNE_PAGES_ADMIN_TOKEN` only in write mode.

## The backend (when a feature needs it)

`backend/` deploys to any host that runs Python:

1. Provision (Render/Fly.io/Railway free tier is fine to start).
2. `pip install -r backend/requirements.txt`
3. Start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT` with env vars:
   - `SONNE_DB_PATH` : absolute path to the SQLite file (mount persistent storage)
   - `SONNE_CORS_ORIGINS` : `https://sonnesystems.com`
4. Point site forms at the API base URL.

## Credentials policy

Nobody (human or AI) ever needs the GoDaddy or GitHub **password/OTP** to operate this project.
GitHub: `gh auth login --web` (browser OAuth). GoDaddy: DNS edits are made by the owner in the
dashboard, or via a scoped, revocable API key. Passwords and one-time codes are never shared, ever.
