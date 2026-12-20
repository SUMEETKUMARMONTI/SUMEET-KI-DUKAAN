# SUMEET KI DUKAAN

**Built by Sumeet Kumar Monti** · Python & FastAPI Developer · Data Science · Technical Trainer

[Portfolio](https://sumeet-kumar-monti.vercel.app/) · [LinkedIn](https://www.linkedin.com/in/sumeetkumarmonti932003/) · [GitHub](https://github.com/SUMEETKUMARMONTI)

[Live storefront](https://sumeet-ki-dukaan.onrender.com) · [Interactive API](https://sumeet-ki-dukaan.onrender.com/docs) · [CI results](https://github.com/SUMEETKUMARMONTI/SUMEET-KI-DUKAAN/actions) · [Developer guide](docs/guide.md)

SUMEET KI DUKAAN is a full-stack store built around a checkout problem. When two customers try to buy the last speaker, only one should get an order. The other should keep their cart. A PostgreSQL concurrency test checks both outcomes.

![SUMEET KI DUKAAN homepage](docs/screenshots/store-desktop-light.jpg)

**Try it** — Choose **Shop audio**, open **Pebble Pocket Speaker**, and explore the image gallery and reviews. A cold start on the [free Render service](https://render.com/docs/free) can delay the first request. Use a real inbox for verification and a fictional shipping address. The demo QR confirms the order, releases stock and queues a receipt. There is no charge or shipment.

## Screenshots

These are production-build previews using the 50-product seed catalog and simulated public API responses. No customer data appears in the screenshots.

| Page | Desktop | Mobile |
| --- | --- | --- |
| Home | [Light](docs/screenshots/store-desktop-light.jpg) · [Dark](docs/screenshots/store-desktop-dark.jpg) | [Light](docs/screenshots/store-mobile-light.jpg) · [Dark](docs/screenshots/store-mobile-dark.jpg) |
| Product listing | [Light](docs/screenshots/category-desktop-light.jpg) · [Dark](docs/screenshots/category-desktop-dark.jpg) | [Light](docs/screenshots/category-mobile-light.jpg) · [Dark](docs/screenshots/category-mobile-dark.jpg) |
| Product details | [Light](docs/screenshots/product-desktop-light.jpg) · [Dark](docs/screenshots/product-desktop-dark.jpg) | [Light](docs/screenshots/product-mobile-light.jpg) · [Dark](docs/screenshots/product-mobile-dark.jpg) |
| Customer login | [Light](docs/screenshots/login-desktop-light.jpg) · [Dark](docs/screenshots/login-desktop-dark.jpg) | [Light](docs/screenshots/login-mobile-light.jpg) · [Dark](docs/screenshots/login-mobile-dark.jpg) |

## Design Decisions

- Deep teal (#00665C) marks primary actions. Marigold (#FFB547) highlights the bag count and rotating daily pick. The dark theme uses mint (#67DED0) on charcoal (#101918).
- Self-hosted Inter and Lucide icons keep typography and navigation consistent without external font calls.
- Shared controls live in `frontend/ui.tsx`. CSS variables in `frontend/system.css` define colour, spacing, focus, radius and motion. Native dialogs, keyboard navigation, reduced-motion rules and explicit labels support accessible interaction.
- A category gallery shares the product image sheets. Local WebP variants reduce transfer size. Only the admin workspace loads its own JavaScript chunk.
- Trending is editorial. The daily pick rotates at midnight IST. Price comparisons reflect higher prices observed on this device. Newsletter, coupon and local image upload are previews. Persist product photos with hosted URLs.
- Run `npm run test:shell` inside `frontend` after `npm ci` with Edge on Windows or Chrome elsewhere. It uses isolated responses at 360, 768, 1280 and 1920 px. The CI integration job separately exercises the PostgreSQL, Redis and Mailpit stack.

## Features

| Area | What you can do |
| --- | --- |
| Customers | Register, sign in, manage a persistent cart and track orders. Review a product after delivery. |
| Catalog | Search 50 seeded products across five categories, filter results, sort by price and page through matches. |
| Operations | Manage products and images, inspect sales and low stock, and update fulfillment status as an admin. |
| Local sandbox | Reset a password through Mailpit, pay through Stripe test mode and receive a confirmation after a verified webhook. |

## Run locally

Install Docker with Compose v2 and Linux containers. From the cloned repository root, start the stack and seed the catalog in one command in Bash or PowerShell 7.

```sh
docker compose up --build -d && docker compose exec -T api python -m app.seed
```

Open the [store](http://localhost:5173), [Swagger UI](http://localhost:8000/docs), [health check](http://localhost:8000/health) or [Mailpit](http://localhost:8025). Rerunning the seed skips existing slugs. Use `docker compose down` to stop and retain data. The local database trusts clients on its private socket. Keep this setup on a development machine.

No payment keys are needed for browsing. See the [Stripe walkthrough](docs/guide.md#stripe-sandbox-walkthrough) for optional .env settings and the [admin guide](docs/guide.md#admin-dashboard-and-reviews) for local role setup.

## Email verification

The store requires new customers and invited admins to verify their email before signing in. Test locally with [Mailpit](http://localhost:8025) and the [verification walkthrough](docs/guide.md#step-6--signup-verification-on-the-feature-branch). Configure an outbound sender before rolling out this change.

## Sign in and sign up

[Customer sign in](https://sumeet-ki-dukaan.onrender.com/login) returns shoppers to the store. [Admin sign in](https://sumeet-ki-dukaan.onrender.com/admin/login) opens the store dashboard. A valid password on the wrong page returns HTTP 403 without issuing tokens.

[Customer signup](https://sumeet-ki-dukaan.onrender.com/signup) creates a shopping account. [Admin signup](https://sumeet-ki-dukaan.onrender.com/admin/signup) requires a private invitation and opens the dashboard. Both pages are also available from **Account → Sign in**. Use disposable details for this demo.

## Step 3B · Admin invites

Public registration always creates a customer. A private `ADMIN_SECRET_KEY` prevents anyone without an invitation from registering as an admin. Generate a separate key with `python -c "import secrets; print(secrets.token_urlsafe(32))"` and save it in the ignored root `.env`. Never put it in Vite settings, source control or a URL. Render generates its own key.

After restarting the API, use [Swagger](http://localhost:8000/docs) to POST `/api/v1/admin/signup` with a new `email`, a `password` of at least 12 characters and at most 72 UTF-8 bytes and the key as `invite_code`. Successful signup returns 201. The shared code is reusable until rotated. Rotate it after onboarding. Existing customers cannot be promoted through signup.

The API uses `secrets.compare_digest`, logs rejected comparisons without credentials and limits signup to 10 requests per IP per minute via Redis. A blank key disables signup in development. `ENVIRONMENT=production` or `SHOP_HOSTED=true` requires at least 16 non-padding characters at startup.

## Step 4 · Email setup

Choose one profile in the root `.env` using [.env.example](.env.example). Both password resets and order confirmations use the same transport.

| Provider | SMTP_HOST | SMTP_PORT | SMTP_USER | SMTP_PASSWORD | SMTP_STARTTLS |
| --- | --- | --- | --- | --- | --- |
| [Mailtrap free sandbox](https://docs.mailtrap.io/email-sandbox/setup) | sandbox.smtp.mailtrap.io | 2525 | Sandbox inbox username | Sandbox inbox password | true |
| [Gmail](https://support.google.com/accounts/answer/185833) | smtp.gmail.com | 587 | Full Gmail address | 16-character app password without spaces | true |
| [Brevo SMTP](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP) | smtp-relay.brevo.com | 2525 | Brevo SMTP login | Brevo SMTP key | true |

### Brevo for the hosted demo

Verify a sender under [Brevo senders](https://app.brevo.com/senders) and confirm transactional sending is enabled. Set EMAIL_FROM to the verified address and use the SMTP login and key from the SMTP & API settings. A free mailbox may appear under a Brevo-managed domain. Send a test to your own inbox first and check both receipt and delivery logs. Never commit the key or put it in Vite settings.

For an isolated local test, use the Brevo example in .env.example, stop any conflicting stack, then run `docker compose -p mailcheck up -d --build api storefront`. Use only your own test address at /signup and confirm the code completes verification. Keep the worker stopped during this check. Restore Mailpit before running the automated suite. Migration 0010 holds unsent legacy receipts for manual review. Its log reports the number held. Set BREVO_PREFLIGHT=1 on Render for the initial rollout to check SMTP authentication before migrations, then remove it so later cold starts are independent of Brevo availability.

### Local testing

Mailtrap captures messages in its sandbox. Gmail delivers to real recipients. Enable Google 2-Step Verification and create an app password if your account supports it. Keep your regular password private. Use a test account you control.

Run `docker compose up -d --build api worker` after changing settings. Register, then choose **Forgot password** and check the selected inbox. Compose defaults to Mailpit when SMTP_HOST is omitted. Explicitly set `SMTP_HOST=` and clear SMTP credentials to see signup and reset codes in `docker compose logs -f api` in development only. Protect those logs. Production without a provider returns 503 for signup and recovery and keeps receipts queued. Delivery failures never print codes.

See the [authentication audit](docs/auth-audit.md) for the implementation and test matrix. New passwords use [bcrypt](https://pypi.org/project/bcrypt/) at cost 12. Legacy Argon2id accounts migrate after successful login when the password fits bcrypt. Longer passphrases keep their original hash until reset.

## Tech stack

- **API** — Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic and PostgreSQL 16
- **Client** — React, TypeScript, Vite and Tailwind CSS
- **Identity and jobs** — JWT, bcrypt (legacy Argon2id verification), Redis, Celery and Stripe test mode
- **Delivery** — Docker Compose, GitHub Actions and a [Render Blueprint](render.yaml)
- **Quality** — pytest, HTTPX, factory-boy, Node tests, Ruff, Black, mypy and pre-commit

## Architecture

The local stack keeps the worker and scheduler separate. The public demo serves the compiled client from FastAPI and runs a worker in the same container to stay within the free plan. Background processing pauses during sleep.

```mermaid
flowchart LR
    UI[React] --> Proxy[Nginx]
    Proxy -->|/api/v1| API[FastAPI routers]
    API --> S[Services]
    S --> R[Repositories]
    R --> ORM[SQLAlchemy models]
    ORM --> DB[(PostgreSQL)]
    Alembic --> DB
    API -->|Rate limits| Redis
    S -->|PaymentIntent| Stripe
    Stripe -->|Signed webhook| API
    Beat[Celery Beat] --> Redis --> Worker[Celery worker]
    Worker --> DB
    Worker --> Mailpit
```

## Entity relationships

```mermaid
erDiagram
    USERS ||--o{ AUTH_GRANTS : authorizes
    USERS ||--o| CARTS : owns
    CARTS ||--o{ CART_ITEMS : contains
    PRODUCTS ||--o{ CART_ITEMS : appears_in
    CATEGORIES ||--o{ PRODUCTS : groups
    PRODUCTS ||--o{ PRODUCT_IMAGES : has
    USERS ||--o{ ORDERS : places
    ORDERS ||--o| CONFIRMATIONS : queues
    ORDERS ||--o{ ORDER_ITEMS : contains
    PRODUCTS ||--o{ ORDER_ITEMS : references
    USERS ||--o{ REVIEWS : writes
    PRODUCTS ||--o{ REVIEWS : receives
```

## Challenges & Design Decisions

- **Concurrent checkout.** Lock product rows in ascending ID order to reduce deadlocks. Validate every quantity before committing stock changes, order lines and cart removal together. A stock conflict returns HTTP 409.
- **Changing prices.** Store integer paise for INR prices and copy prices and names into order lines. Editing the catalog leaves old receipts intact.
- **Retried payments.** Bind a PaymentIntent to an order and verify signed events against its amount and currency. A locked pending order can transition to paid once.
- **Email failures.** Commit a unique confirmation record with the payment. Celery retries pending mail. A crash after SMTP acceptance can still cause a duplicate.
- **Catalog performance.** Join categories and batch image loading. A nonempty page uses three catalog queries including the count. Deep offsets remain a scaling limit.

## Tests

With Compose running and Node 24 installed, run the integration suite against the local development stack and test the client.

```sh
docker compose exec -T -e SHOP_TEST_POSTGRES=postgresql+psycopg://postgres@/shop?host=/var/run/postgresql -e SHOP_TEST_REDIS=redis://redis:6379/15 -e COVERAGE_FILE=/tmp/.coverage api python -m pytest -q -p no:cacheprovider --cov=app --cov-report=term-missing --cov-fail-under=80
npm --prefix frontend ci
npm --prefix frontend test
npm --prefix frontend run build
```

The [deployment build](https://github.com/SUMEETKUMARMONTI/SUMEET-KI-DUKAAN/actions/runs/50348869178) passed 41 backend tests and 5 frontend tests with 93.50% backend coverage. CI enforces an 80% backend minimum. See [integration details](docs/guide.md#full-integration-run) and [deployment notes](docs/guide.md#render-portfolio-deployment).

## Integrated release checks

The integration branch combines signup verification with the customer and admin panels. Use a fresh Compose project to test this branch after stopping any other stack using the same ports. Configure the admin invite as described in Step 3B and leave SMTP_HOST unset for [Mailpit](http://localhost:8025).

```sh
docker compose -p integrated up --build -d
docker compose -p integrated exec -T api python -m app.seed
docker compose -p integrated exec -T api alembic check
docker compose -p integrated exec -T api python -m pytest -q
```

The default test command skips tests requiring dedicated PostgreSQL and Redis settings. [CI](.github/workflows/quality.yml) supplies both and runs the customer and admin browser journeys. Use [customer signup](http://localhost:5173/signup) and [admin signup](http://localhost:5173/admin/signup) with separate test accounts. Verify each address in Mailpit and sign in to the corresponding panel.

Migration 0009 joins the two histories. Run the normal upgrade to head from either branch. Accounts predating OTP retain access, including existing panel users. This exemption does not establish mailbox ownership. Pending OTP accounts remain pending. Back up any persistent database before upgrading. Configure and validate a production sender before deployment. Without one, production signup and recovery return 503.

Use Categories to manage empty categories and Inventory to archive products. Customers lets you find a test account by email, block it and restore access. Reviews lets you hide or restore feedback. Hidden feedback is excluded from public ratings. See the [audit](docs/auth-audit.md) for test evidence.

© 2026 Sumeet Kumar Monti. All rights reserved. Third-party dependencies and assets retain their respective licenses.
