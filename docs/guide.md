# SUMEET KI DUKAAN developer guide

Run commands from the repository root unless specified otherwise.

## Currency

API fields ending in _cents retain their names for compatibility. Catalog prices and new orders use INR paise. Migration 0005 applies a fixed demo price scale of 80 rupees per former dollar to unchanged seed products. This is not a live exchange rate. Review custom prices manually. Earlier orders retain USD and are excluded from INR revenue.

## Run locally

Install Docker Desktop with Linux containers and Compose v2. From this directory run

```sh
docker compose up --build -d
```

Run `docker compose exec api python -m app.seed` once for demo data and browse the [storefront](http://localhost:5173). Open [health](http://localhost:8000/health) after startup. Expect `{"status":"ok"}`. The API waits for a successful migration. Redis counts authentication attempts. Mailpit captures local recovery emails. Use `docker compose logs db migrate api` for startup errors and `docker compose down` to stop while retaining data.

Optional configuration lives in .env (copy .env.example). CORS defaults to the Vite origin. For Python outside Compose, set DATABASE_URL to your own postgresql+psycopg connection URL.

**Development only.** PostgreSQL disables TCP and shares a Unix socket with the API and migration containers. Socket clients are trusted and run as the database owner. Keep this volume private. Deployment requires separate restricted credentials and managed secrets.

## Verify

```sh
docker compose exec api python -m pytest -q -p no:cacheprovider
docker compose exec api alembic current
docker compose exec api alembic check
docker compose exec db psql -U postgres -d shop -c "\dt"
```

The test uses disposable SQLite for upgrade, schema comparison, constraints, readiness and rollback. The other commands inspect PostgreSQL. Expect revision 0006 at head and eleven domain tables plus alembic_version. Never downgrade a populated database to base because that drops all tables.

## Authentication walkthrough

Use [Swagger](http://localhost:8000/docs) under /api/v1/auth. Use disposable local accounts only. Anyone with access to [Mailpit](http://localhost:8025) can read recovery codes.

1. POST /register, verify the email as described in Step 6, then POST /login with the same JSON, for example `{"email":"buyer@example.com","password":"local-example-12345"}`. New passwords must contain at least 12 characters and fit in 72 UTF-8 bytes.
2. Paste the access token into Authorize. GET /me returns your profile. GET /admin returns 403 for customers.
3. Follow [Step 3B](../README.md#step-3b--admin-invites) to create a separate invited admin. Use POST /api/v1/admin/login with that account and verify GET /admin returns 200.
4. POST /refresh with `{"refresh_token":"..."}`. Save the new pair. POST /logout with the latest refresh token. GET /me should now return 401.
5. POST /forgot-password with just the email field. Copy the code from your configured inbox or local development console into POST /reset-password with fields token and new_password. Log in again with the new password.
6. To check Redis, send 11 POST /forgot-password requests within a minute for an unregistered email. Expect 429 once the per-IP, per-route quota of 10 writes is exceeded. Redis outages return 503 for writes.

### Step 3 · Role checks

In Swagger, GET /api/v1/auth/me should work for either account. GET /api/v1/cart requires a customer. GET /api/v1/admin/dashboard requires an admin. Expect 401 without a bearer token and 403 with the other role. Use separate accounts for testing. Admin sign-in opens the dashboard directly.

Run `docker compose exec api python -m pytest tests/test_auth.py -k roles -q` and `npm --prefix frontend test`. See the [route matrix](auth-audit.md#step-3--role-dependencies).

### Step 4 · Signup pages

Open [customer signup](http://localhost:5173/signup) or [admin signup](http://localhost:5173/admin/signup). Reload either page to verify direct routing. Mismatched passwords should stop submission. Switch forms to clear sensitive fields. Set ADMIN_SECRET_KEY as described in the README to test a valid admin invitation. Use separate email addresses for each role.

Run `npm --prefix frontend test` for form validation and payload tests. The integration CI job runs `node frontend/signup.browser.mjs` against its disposable stack on port 10000. It creates temporary users with generated passwords and a fresh admin invite. Keep these tests separate from live customer data.

### Step 5 · Role-specific sign in

[Customer sign in](http://localhost:5173/login) calls POST /api/v1/auth/login. [Admin sign in](http://localhost:5173/admin/login) calls POST /api/v1/admin/login. Both take only email and password. Try both roles on the opposite page to verify HTTP 403. Invalid credentials return 401. After a successful sign-in, customers return to shopping and admins see the dashboard.

Run `docker compose exec api python -m pytest tests/test_auth.py -k login_roles -q`. The hosted smoke test covers both browser paths and returning from password recovery.

### Step 6 · Signup verification on the feature branch

The public store stays on Step 5 until an email provider is ready. In this branch, run `docker compose up --build -d`, then use [signup](http://localhost:5173/signup) or [admin signup](http://localhost:5173/admin/signup). Use a separate email for each account. Find the six-digit code in [Mailpit](http://localhost:8025). If you explicitly set SMTP_HOST to an empty value without a provider, look in the development API console. Enter the code on [Verify email](http://localhost:5173/verify-email), then sign in on the appropriate page. Signing in with valid pending credentials also opens verification.

- POST /api/v1/auth/verify-email takes email and a six-digit code string, including any leading zero. Success returns 204. The code is consumed and no session is issued until sign-in.
- POST /api/v1/auth/resend-otp takes email. A new code replaces the old one after a 60-second cooldown. The server enforces the cooldown across refreshes.
- Each code expires after 10 minutes and permits five guesses. Request another code after expiry or exhaustion. A failed delivery never prints the code. Retry using resend.
- Migration 0006 preserves access for existing accounts by setting their verification flag. It does not establish historical mailbox ownership. New signups default to unverified. Resolve pending accounts before attempting a downgrade.
- Configure stable JWT_SECRET and outbound mail before deploying. Codes use a keyed digest bound to account and issuance time. Changing the signing secret invalidates pending codes. Production without a sender rejects new registration before writing an account.

Run `docker compose exec api python -m pytest tests/test_auth.py -k otp -q`. The disposable CI stack sends mail to Mailpit and checks both signup flows. The public demo never receives test registrations.

### Session design

Access lasts up to 15 minutes. Refresh rotation keeps the original seven-day deadline. A database lookup enables immediate revocation and role changes. PostgreSQL locks the account before changing grants. Replaying a signed spent refresh token invalidates that session, so clients should serialize refresh requests. Only token digests are stored. Reset codes expire after 15 minutes. Resetting invalidates all devices.

Local development uses a random signing key per API process. Restarting invalidates tokens. For persistence or multiple workers, set JWT_SECRET in .env to a private random value generated with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Keep it out of Git. The local SMTP task has no delivery retries. Live email infrastructure and expired-grant cleanup remain deployment work.

## Catalog walkthrough

After starting Compose, load the optional demo catalog with `docker compose exec api python -m app.seed`. The command inserts 50 items across five categories into an empty store. Existing slugs are skipped so edited stock and prices survive reruns. Demo products start with empty galleries.

Browse [categories](http://localhost:8000/api/v1/categories) or [kitchen items matching coffee](http://localhost:8000/api/v1/products?category=kitchen&q=coffee&sort=price_asc). GET /api/v1/products/{pid} accepts a numeric ID.

| Query field | Meaning |
| --- | --- |
| q | Literal case-insensitive substring in name or description |
| category | Category slug |
| min_price, max_price | Inclusive bounds in paise |
| in_stock | true for available items, false for sold out |
| sort | featured, newest, price_asc, price_desc or name |
| page, page_size | Start at 1, default 20 items, maximum 100 |

Use the admin walkthrough above and Swagger to POST /api/v1/products. Replace category_id with an existing ID and use your own HTTP or HTTPS image URLs in display order.

```json
{"name":"Canvas Tote","slug":"canvas-tote","category_id":1,"description":"Cotton tote with an interior pocket.","price_cents":2499,"stock":15,"active":true,"images":[]}
```

PUT /api/v1/products/{pid} replaces all fields including up to 12 image URLs. DELETE archives the item. Restore it with a full PUT and active set to true. Category creation and replacement accept name and slug. DELETE /api/v1/categories/{cid} requires an empty category.

### Catalog design decisions

- A count, a page joined with categories and one batched image lookup keep nonempty pages at three SQL statements. Product ID breaks sort ties. Offset pagination supports numbered pages but deep offsets can be expensive.
- Migration 0003 requires permission to install pg_trgm or an existing installation. PostgreSQL GIN indexes cover lowercased names and descriptions for substring searches. These indexes are managed explicitly by the migration. SQLite skips them.
- Run `docker compose exec api python -m pytest tests/test_catalog.py -q -p no:cacheprovider` for catalog checks.


## Cart and checkout

Run the seed command, sign in through Swagger and select an available product ID from GET /api/v1/products?in_stock=true. The following paths use the /api/v1 prefix.

| Method and path | Behavior |
| --- | --- |
| GET /cart | Fetch current prices, availability and total paise |
| POST /cart/items | Add units with `{"product_id":2,"quantity":1}` |
| PUT /cart/items/2 | Set absolute quantity with `{"quantity":2}` |
| DELETE /cart/items/2 | Remove a product by ID |
| POST /checkout | Submit `{"shipping_address":"12 Market Street, Pune"}` to reserve inventory and create a pending order |
| GET /orders?page=1&page_size=20 | Read your order summaries, newest first |
| GET /orders/1 | Read your receipt and shipping address |
| GET /admin/orders | List all summaries as an administrator |
| PUT /admin/orders/1/status | Submit `{"status":"cancelled"}` to release a pending reservation |

Quantities range from 1 to 999. Prices are recalculated at checkout. The total covers merchandise only. Pending reservations become eligible for cleanup after 30 minutes. Administrators can move a paid order to shipped and then delivered. They cannot mark an order paid.

### Transaction design

The user row serializes cart edits even on first use. Checkout locks products in ascending ID order with SELECT FOR UPDATE to reduce deadlock risk. It validates all lines, snapshots prices, decrements inventory and clears the cart in one transaction. Conflicts return 409 and leave the cart intact. Cancellation locks the order before returning stock, preventing double restoration.

### PostgreSQL race test

Use this command in the development stack to run all tests including the last-unit race. The test creates and drops its own randomly named schema. The database role needs CREATE permission. Without SHOP_TEST_POSTGRES the race is skipped.

```sh
docker compose exec -e SHOP_TEST_POSTGRES=postgresql+psycopg://postgres@/shop?host=/var/run/postgresql api python -m pytest -q -p no:cacheprovider
```

Two workers synchronize immediately before locking the same product. Expect one pending order, one conflict, zero remaining units and one intact cart line.


## Stripe sandbox walkthrough

Use one Stripe sandbox for the CLI and the server. No real card data or live keys. Install the [Stripe CLI](https://docs.stripe.com/stripe-cli/use-cli) and keep the listener running in a separate terminal.

```sh
stripe login
stripe listen --events payment_intent.succeeded,payment_intent.payment_failed,payment_intent.canceled --forward-to http://localhost:8000/api/v1/payments/webhook
```

1. In local .env set STRIPE_SECRET_KEY to the sandbox secret key (sk_test_ prefix) and STRIPE_WEBHOOK_SECRET to the whsec_ value printed by the listener. Restart the stack with `docker compose up --build -d`. Keep both values private. Without them the rest of the app runs but payment operations are disabled.
2. Follow the catalog and checkout walkthrough to create a fresh pending order. Use INR totals between 50 and 99,999,999 paise. In Swagger POST /api/v1/payments/orders/{oid}/intent with the returned order ID. Only the owner can request an intent. Keep client_secret private.
3. Substitute the returned payment_intent_id for pi_REPLACE below. This uses Stripe's sandbox payment method to confirm that specific order.

```sh
stripe payment_intents confirm pi_REPLACE --payment-method=pm_card_visa
```

4. Expect HTTP 204 in the listener, status paid on GET /api/v1/orders/{oid} and a confirmation in [Mailpit](http://localhost:8025) after the next 30-second scan. Inspect `docker compose logs api worker beat` if needed. Generic CLI fixture events have unrelated IDs and are ignored.
5. Test locally without a Stripe account using `docker compose exec api python -m pytest tests/test_payments.py -q -p no:cacheprovider`. The suite signs requests locally, simulates Stripe HTTP and SMTP, and runs Celery tasks inline.

### Payment design decisions

- Each order has a stable idempotency key and unique PaymentIntent binding. The webhook verifies the raw request signature, test mode, amount received, INR currency and order metadata. A locked pending order can transition only once. Declines leave it retryable.
- A paid order and its unique confirmation record commit together. Celery Beat schedules scans every 30 seconds. Workers lock unsent records and retry mail failures. A crash after SMTP acceptance but before marking delivery can still duplicate email.
- After 30 minutes, workers release unpaid stock only when no intent exists or cancellation is confirmed. Processing or successful payments keep their inventory. If a success event is missed, replay the signed event through Stripe before fulfillment. The order lock spans Stripe requests, so slow responses can delay concurrent updates to that order.
- Local development uses Mailpit and one Beat scheduler. Use [Stripe testing documentation](https://docs.stripe.com/testing) for sandbox payment methods.


## Storefront

Compose builds the frontend and serves it on port 5173. Nginx forwards /api to FastAPI. The storefront uses a featured sort for the first eight demo picks and falls back to ID order. The 50 seed slugs map to local AI-generated product illustrations. Catalog image URLs take precedence.

For card entry, configure both server secrets from the Stripe walkthrough and set VITE_STRIPE_PUBLISHABLE_KEY in the root .env to the matching pk_test_ key before rebuilding. Only the publishable key belongs in browser configuration. Without keys, checkout ends at a pending reservation. Resume through Account → Order history.

For local React development, start the API with `docker compose up --build -d api worker beat` and seed it. Stop the storefront container first if port 5173 is occupied. In frontend run `npm ci`, then `npm run dev`. Vite proxies API requests to 127.0.0.1:8000. Use frontend/.env.local for the publishable key in this mode. Run `npm run build` for strict type checking and the production bundle.

### Browser smoke test

1. Search for coffee and verify the dripper and grinder appear. Apply a maximum price of ₹1,600 to leave only the dripper.
2. Select an available product, register a disposable customer and add it to the bag. Change its quantity and check the total.
3. Enter a test shipping address and reserve. Verify the pending order appears in history and the bag is empty.
4. With sandbox keys and the webhook listener enabled, complete test payment. Check the server-confirmed status and Mailpit receipt.
5. Repeat browsing at a 390 px width. The category strip scrolls horizontally.

### Frontend design decisions

The client keeps JWTs in memory and shares a refresh request across concurrent 401 responses. Reloading signs the user out. Carts and orders persist on the server. Saved item snapshots are local to the browser and may show stale prices until opened. The payment screen uses Stripe Elements and polls the backend for the webhook-confirmed order status.


## Admin dashboard and reviews

Start Compose and load the catalog as described above. Create a dedicated operator through POST /api/v1/admin/signup using a private invite code. Sign out and back in to refresh navigation. Open Account → Store dashboard. Keep a separate customer for checkout.

- Overview shows gross merchandise sales over 7, 30 or 90 UTC calendar days by order placement date. Only paid, shipped and delivered orders count. Customer and order counts are all-time. Hover, focus or tap a bar for the daily amount and purchase count. Empty dates have zero sales.
- Inventory includes archived records. The low-stock alert includes published items with five or fewer units. Edit an item and uncheck Published to archive it. Recheck to restore it. The editor sends expected_stock so a concurrent inventory change rejects a stale save with 409. Reopen the editor before retrying.
- Orders supports status filtering and fulfillment. Open an order to view its shipping address and lines. Only pending orders can be cancelled, only paid orders can ship and only shipped orders can be delivered.
- Reviews require a delivered order line for the exact buyer and product. Open a delivered receipt as the customer and use Review to reach the product page. One 1–5 star review per buyer and product is allowed. Public pages show five reviews at a time and an average across all pages. Reviews omit account identifiers.

### Admin verification

Run `docker compose exec api python -m pytest tests/test_admin.py -q -p no:cacheprovider`. Run `npm run build` from frontend for the production bundle. A new store has no sales until a test payment succeeds. Use the Stripe walkthrough above to exercise fulfillment.

### Authorization and reporting decisions

The admin navigation reflects the role returned by /auth/me. The backend independently checks each request with require_admin. Aggregation runs in SQL and sends daily totals to React. This is a storefront sales view, not a ledger of Stripe settlement dates or processing fees. A database uniqueness constraint handles concurrent review submissions.


## Testing and continuous integration

Open the repository root (the directory containing compose.yaml). Use Python 3.12, Node 24 and Git. For Windows PowerShell, create a development environment and install the local hooks as follows.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
python -m pip check
npm --prefix frontend ci
python -m pre_commit install
```

Activate the environment before committing. The hooks use local executables. Reinstall the hooks after moving the project. Run the same checks manually before the initial commit, since pre-commit --all-files only sees files known to Git.

```sh
python -m ruff check app tests migrations
python -m black --check app tests migrations
python -m mypy app
python -m pytest -q --cov=app --cov-report=term-missing --cov-report=html
npm --prefix frontend run format:check
npm --prefix frontend test
npm --prefix frontend run build
```

Open htmlcov/index.html for line-level results. The 80% threshold covers Python application statements and branches combined. The Node tests exercise the TypeScript API client separately. Run `python -m pre_commit run --all-files` on a checkout with tracked files.

### Full integration run

After starting Compose, use the following single command in the development stack. The test database role must be allowed to create and drop a temporary schema. The Redis test uses a random client key and removes it afterward. Use isolated test services.

```sh
docker compose exec -T -e SHOP_TEST_POSTGRES=postgresql+psycopg://postgres@/shop?host=/var/run/postgresql -e SHOP_TEST_REDIS=redis://redis:6379/15 -e COVERAGE_FILE=/tmp/.coverage api python -m pytest -q -p no:cacheprovider --cov=app --cov-report=term-missing --cov-fail-under=80
```

Without those two environment variables the corresponding external-service tests skip. Most HTTP tests use disposable SQLite databases. Factory Boy builds test users, categories and products. FakeRedis runs the Lua rate limiter locally. The PostgreSQL test synchronizes two purchases of the last unit. Stripe HTTP and email delivery are simulated.

### CI pipeline

Keep .github/workflows/quality.yml at the repository root under .github/workflows. Pushes, pull requests and manual runs start four jobs. Python runs dependency and quality checks. The frontend job checks formatting, runs Node tests and uploads the compiled storefront. The integration job builds Compose services, checks migration drift and the Nginx proxy, then runs pytest against the test stack and publishes coverage XML. It needs no Stripe credentials. The fourth job smoke-tests the hosted image with PostgreSQL and Redis before automatic deployment.

### What the tests protect

Coverage catches untested paths while explicit assertions verify the outcomes. Tests cover rejected payments, duplicate cancellations, authentication outages, stale inventory and concurrent checkout. A session generation counter prevents an old request from being retried under a different customer after logout. Refreshing the current customer's tokens preserves that generation.


## Render portfolio deployment

[Launch the Blueprint](https://render.com/deploy?repo=https://github.com/SUMEETKUMARMONTI/SUMEET-KI-DUKAAN) from this repository. Review all three free plans and the region before applying. Keep the database and Key Value private. The Blueprint generates independent admin invite and JWT secrets and connects the internal URLs. Automatic deploys follow passing checks. Use one web instance only.

- Dockerfile.render compiles the React app, installs only runtime dependencies and serves static files and FastAPI on the same origin. Render terminates HTTPS. Startup applies migrations and adds missing seed products. Check /health, /docs and /api/v1/products on the assigned domain.
- The demo runs one Celery solo worker with a 30-second dispatcher inside the web service. On the free plan, sleep pauses dispatch and unpaid order cleanup until the next wake. The first request may be slow. A separate always-on worker and scheduler are preferable for production.
- [Render free limits](https://render.com/docs/free) include PostgreSQL expiry after 30 days and nonpersistent cache data. Use fictional customer details and unique test passwords. This is a demo with disposable data. Do not share admin credentials.
- Hosted mail can use Brevo SMTP on port 2525 with STARTTLS and a verified EMAIL_FROM as described in the README. Alternatively use the Resend HTTPS API. Set RESEND_API_KEY and EMAIL_FROM together using a verified sender. Without a mail provider, signup and password recovery report unavailable and confirmations stay queued. Use a sandbox recipient policy for public demos and review queued recipients before enabling delivery.
- For optional payments set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET together. Register the public /api/v1/payments/webhook URL for the three test events in the Stripe walkthrough. Set VITE_STRIPE_PUBLISHABLE_KEY to the matching test publishable key and rebuild. Never put secrets in VITE_ variables.
- To roll back, choose the previous compatible deployment in Render. Check migration compatibility before rolling back code. Back up data before any destructive schema operation.
