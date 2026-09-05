# Tend landing page

The landing page is a static site protected by Vercel Routing Middleware while
Tend is in private preview.

## Verification

```sh
bun test
```

Use a Vercel Preview deployment for manual browser testing so Routing
Middleware receives the environment configured by Vercel.

The production project must define `TEND_WIP_PASSWORD` in both the Preview and
Production environments. The value is read only by server-side middleware. A
successful unlock creates a signed, seven-day `HttpOnly` session cookie; the
password is never embedded in the page or stored in the cookie.

GitHub Actions runs the middleware behavior suite on relevant pushes and pull
requests. Vercel's Git integration deploys previews for branches and production
from `main`, with this directory configured as the Vercel project root.
