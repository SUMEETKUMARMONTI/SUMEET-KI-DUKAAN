# SUMEET KI DUKAAN

**Built by Sumeet Kumar Monti** · Python & FastAPI Developer · Data Science · Technical Trainer

[Portfolio](https://sumeet-kumar-monti.vercel.app/) · [LinkedIn](https://www.linkedin.com/in/sumeetkumarmonti932003/) · [GitHub](https://github.com/SUMEETKUMARMONTI)

[Live storefront](https://sumeet-ki-dukaan.onrender.com) · [Interactive API](https://sumeet-ki-dukaan.onrender.com/docs) · [CI results](https://github.com/SUMEETKUMARMONTI/SUMEET-KI-DUKAAN/actions) · [Developer guide](docs/guide.md)

SUMEET KI DUKAAN is a full-stack store built around a checkout problem. When two customers try to buy the last speaker, only one should get an order. The other should keep their cart. A PostgreSQL concurrency test checks both outcomes.

![SUMEET KI DUKAAN storefront, Audio category and Pebble Pocket Speaker details](docs/demo.gif)

**Try it** — Select **Shop audio**, open **Pebble Pocket Speaker** and check its stock and reviews. The [free Render service](https://render.com/docs/free) can take about a minute to wake up. Its database expires after 30 days. Use fictional details. Stripe test payments and email delivery are disabled on the public instance.

[Desktop screenshot](docs/storefront.jpg) · [Product details](docs/product.jpg) · [Mobile screenshot](docs/mobile.jpg)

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

## Tech stack

- **API** — Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic and PostgreSQL 16
- **Client** — React, TypeScript, Vite and Tailwind CSS
- **Identity and jobs** — JWT, Argon2id, Redis, Celery and Stripe test mode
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

© 2026 Sumeet Kumar Monti. All rights reserved. Third-party dependencies and assets retain their respective licenses.
