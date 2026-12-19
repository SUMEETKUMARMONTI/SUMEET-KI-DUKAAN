# Authentication and account audit

Baseline [2cacd08](https://github.com/SUMEETKUMARMONTI/SUMEET-KI-DUKAAN/tree/2cacd08). Done requires implementation and direct tests. Partial indicates incomplete behavior or coverage. Missing indicates no implementation of the requested flow. Tests cited for a related feature do not cover the missing one. API paths use /api/v1. Browser paths are relative to the site root.

| Item | Baseline | Implementation evidence | Test evidence and gaps |
| --- | --- | --- | --- |
| 1. bcrypt and password rules | Partial | [service.py](../app/auth/service.py) used Argon2id. [schemas.py](../app/auth/schemas.py) required 12–128 characters. [main.tsx](../frontend/main.tsx) repeated the length check. | [test_auth.py](../tests/test_auth.py) test_roles and test_reset covered registration and recovery. No bcrypt or password boundary assertions originally. |
| 2. JWT session lifecycle | Done | [service.py](../app/auth/service.py) _issue, _new, authenticate, refresh and logout sign access for up to 900 seconds and refresh for seven days with a fixed deadline. [models.py](../app/models.py) AuthGrant stores a digest. | [test_auth.py](../tests/test_auth.py) test_rotation and test_logout. Added test_session_contract during the audit and ran it against baseline code to check lifetimes, SHA-256 digests before and after rotation and post-logout rejection. [api.test.mjs](../frontend/api.test.mjs) checks concurrent refresh. |
| 3. Current user and role dependencies | Partial | [auth/router.py](../app/auth/router.py) current_user and require_admin exist. [orders/router.py](../app/orders/router.py) Buyer accepts any signed-in user. No get_current_user or parameterized require_role for both roles. | [test_auth.py](../tests/test_auth.py) test_roles and [test_admin.py](../tests/test_admin.py) test_access cover admin denial. No customer-only denial test. |
| 4. /signup and /admin/signup | Partial | [main.tsx](../frontend/main.tsx) has an in-memory customer registration form. [auth/router.py](../app/auth/router.py) exposes customer registration and invite signup APIs. Neither requested browser path nor an invite form exists. | [test_auth.py](../tests/test_auth.py) test_roles and test_invite exercise APIs. No browser signup tests. |
| 5. /login and /admin/login | Partial | [main.tsx](../frontend/main.tsx) uses a shared login form. [service.py](../app/auth/service.py) login issues tokens without checking the intended role. | [test_auth.py](../tests/test_auth.py) test_roles checks authorization after login. Neither wrong-role sign-in is tested. |
| 6. Signup verification | Missing | [models.py](../app/models.py) User has no is_verified. [service.py](../app/auth/service.py) request_reset creates a 15-minute recovery JWT. Registration immediately logs in via [main.tsx](../frontend/main.tsx). No hashed signup OTP, 10-minute expiry, five-attempt limit, 60-second resend limit, verification gate or six-box input. | [test_auth.py](../tests/test_auth.py) test_reset and [test_delivery.py](../tests/test_delivery.py) test_smtp exercise recovery only. |
| 7. Customer panel | Partial | [main.tsx](../frontend/main.tsx) shows email, history, receipts and local favorites. [Reviews.tsx](../frontend/Reviews.tsx) supports reviews. Missing profile editing, authenticated password change, customer cancellation and saved addresses. Favorites are browser-local. | [test_auth.py](../tests/test_auth.py) test_roles checks /me. [test_orders.py](../tests/test_orders.py) test_checkout covers receipts and ownership. test_status covers admin cancellation only. [test_admin.py](../tests/test_admin.py) test_reviews covers verified purchases. No customer UI or wishlist tests. |
| 8. Admin panel | Partial | [Admin.tsx](../frontend/Admin.tsx) has reporting, inventory, category selection and order controls. [catalog/router.py](../app/catalog/router.py) provides product and category CRUD with product archival. Missing category management UI, user blocking and review moderation. | [test_admin.py](../tests/test_admin.py) test_metrics and test_inventory, [test_catalog.py](../tests/test_catalog.py) test_admin, [test_orders.py](../tests/test_orders.py) test_fulfillment and test_status. No blocking, moderation or panel UI tests. |
| 9. Signup OTP tests | Missing | [tests](../tests) and [frontend tests](../frontend/api.test.mjs) cover different flows. | Needed cases include verified state, stored digest, delivery, wrong and valid codes, replay, expiry boundary, attempt exhaustion, cooldown, invalidating the prior code, blocked login before verification, successful login afterwards and six-box input behavior. |

## Remediation record

The integrated branch includes steps 1 through 9. Production remains on Step 5. [Migration 0009](../migrations/versions/0009_integrated_auth.py) joins 0006 and 0008. [Upgrade tests](../tests/test_integrated_migrations.py) exercise 0005, 0006, 0007 and 0008 and repeat the upgrade. [Role tests](../tests/test_auth.py) cover customer and admin endpoints, including the new panel routes. [Browser tests](../frontend/signup.browser.mjs) verify both signup flows with Mailpit before exercising their panels.

### Step 1

[Password validation](../app/auth/schemas.py), [hashing and verification](../app/auth/service.py) and [frontend validation](../frontend/api.ts) enforce a 12-character minimum and 72 UTF-8 byte maximum on new passwords. Existing Argon2id passwords remain usable. See [test_auth.py](../tests/test_auth.py) for test_bcrypt_policy, test_legacy_password, test_reset and test_invite, and [api.test.mjs](../frontend/api.test.mjs) for the browser policy test.

### Step 3 · Role dependencies

[Authentication dependencies](../app/auth/router.py) now expose `get_current_user`, `require_role("admin")` and `require_role("customer")`. Authentication reads the current database role on each request. The roles are separate. Admins manage orders through admin endpoints and need a separate customer account to buy or review.

| Scope | Routes | Evidence |
| --- | --- | --- |
| Shared | Signed-in profile through /auth/me | [test_roles and test_route_roles](../tests/test_auth.py) |
| Customers | [Cart, checkout and personal orders](../app/orders/router.py), [payment intent](../app/payments/router.py), [review submission](../app/reviews/router.py) | [test_route_roles](../tests/test_auth.py), [test_checkout](../tests/test_orders.py), [test_intent](../tests/test_payments.py), [test_reviews](../tests/test_admin.py) |
| Admins | [Dashboard and inventory](../app/admin/router.py), [catalog writes](../app/catalog/router.py), [order management](../app/orders/router.py) and /auth/admin | [test_route_roles](../tests/test_auth.py), [test_access](../tests/test_admin.py), [test_admin](../tests/test_catalog.py), [test_fulfillment](../tests/test_orders.py) |
| Frontend | [Account loading](../frontend/api.ts) skips the cart for admins. [Storefront](../frontend/main.tsx) opens the dashboard for admins. | [only customer sessions fetch a personal cart](../frontend/api.test.mjs) |

The route matrix exercises 401 without credentials and 403 for the wrong role, plus promotion and demotion with the same JWT. The public catalog and review listing stay readable. Stripe webhooks retain their own signature checks. Dedicated role-specific sign-in pages are tracked separately in Step 5.

### Step 4 · Customer and admin signup

[Storefront forms](../frontend/main.tsx) at /signup and /admin/signup use [separate request payloads](../frontend/api.ts). Both paths support refresh through [FastAPI](../app/hosted.py) and [Nginx](../frontend/nginx.conf). Admin invitations are checked on the server. The browser sends the invite only to the admin registration endpoint.

- [API client tests](../frontend/api.test.mjs) check paths, confirmation, invite errors and which fields leave the browser.
- [Browser tests](../frontend/signup.browser.mjs) exercise both pages on an isolated store, including navigation, denied invites and successful dashboard or customer access.
- [Hosted router tests](../tests/test_hosted.py) check deep links with and without trailing slashes and preserve API 404s.
- [Backend auth tests](../tests/test_auth.py) cover role assignment, invite handling and password rules.

### Step 5 · Role-specific login

[Login forms](../frontend/main.tsx) use [role-specific requests](../frontend/api.ts). The [router](../app/auth/router.py) supplies the expected role. The [service](../app/auth/service.py) checks it after password verification and before issuing any token.

- [test_login_roles](../tests/test_auth.py) checks both wrong-role requests leave zero grants, both correct sessions work and admin throttling is enforced.
- [Browser checks](../frontend/signup.browser.mjs) cover wrong-role forms, cleared passwords on page switch, recovery navigation and correct destinations.
- [API client tests](../frontend/api.test.mjs) check the request fields. [Hosted tests](../tests/test_hosted.py) cover direct links.

### Step 6 · Signup email verification

[User state](../app/models.py) and [migration 0006](../migrations/versions/0006_signup_verification.py) support pending signups. [Server checks](../app/auth/service.py) enforce single-use hashed codes, 10-minute expiry, five attempts, a 60-second resend cooldown, and login and token restrictions. [Delivery](../app/auth/router.py) uses the configured email provider or development console. The [six-box form](../frontend/VerifyEmail.tsx) supports keyboard input, paste and auto-advance.

See [test_signup_otp, test_otp_limits and test_otp_no_provider](../tests/test_auth.py) and the [Mailpit browser flow](../frontend/signup.browser.mjs). This branch does not enable verification on the public deployment.


### Step 7 · Customer panel


| Customer feature | Status | Implementation | Test |
| --- | --- | --- | --- |
| Display name, read-only email, saved addresses | Done | [Customer.tsx](../frontend/Customer.tsx), [customer service](../app/customer/service.py) | [test_customer_panel](../tests/test_orders.py), [checkout browser test](../frontend/signup.browser.mjs) |
| Password change and device revocation | Done | [auth service](../app/auth/service.py) | [test_change_password](../tests/test_auth.py) |
| Order history and pending cancellation | Done | [orders](../app/orders/service.py), [receipt](../frontend/main.tsx) | [test_checkout and test_customer_cancel](../tests/test_orders.py), [browser test](../frontend/signup.browser.mjs) |
| Personal wishlist | Done | [repository](../app/customer/repository.py), [cards](../frontend/main.tsx) | [test_customer_panel](../tests/test_orders.py), [browser persistence](../frontend/signup.browser.mjs) |
| Verified reviews and personal review history | Done | [Reviews.tsx](../frontend/Reviews.tsx), [Customer.tsx](../frontend/Customer.tsx) | [test_reviews](../tests/test_admin.py), [test_customer_panel](../tests/test_orders.py) |

Use the README setup commands with the Compose project name customer7. Sign up, open Account, save a display name and fictional address, then save a product with the heart button. Sign out and back in, open Wishlist and check out using the saved address. Cancel before paying and check Order history. Changing the password ends every active session.


### Step 8 · Admin panel


| Feature | Status | Implementation | Tests |
| --- | --- | --- | --- |
| Dashboard, INR sales, low stock and inventory | Done | [Admin.tsx](../frontend/Admin.tsx), [admin repository](../app/admin/repository.py) | [test_metrics, test_inventory](../tests/test_admin.py) |
| Category creation, editing and deletion of unused categories | Done | [Management.tsx](../frontend/Management.tsx), [catalog service](../app/catalog/service.py) | [test_admin](../tests/test_catalog.py), [admin browser journey](../frontend/signup.browser.mjs) |
| Order status transitions | Done | [Admin.tsx](../frontend/Admin.tsx), [orders service](../app/orders/service.py) | [test_status, test_fulfillment](../tests/test_orders.py) |
| Customer search, block and unblock | Done | [admin service](../app/admin/service.py), [auth service](../app/auth/service.py) | [test_block](../tests/test_auth.py), [browser test](../frontend/signup.browser.mjs) |
| Hide and restore reviews, recalculate public ratings | Done | [Management.tsx](../frontend/Management.tsx), [public listing](../app/reviews/repository.py) | [test_moderation](../tests/test_admin.py) |

Blocking a customer revokes all sessions and recovery grants. Unblocking requires a new login. Admin accounts cannot be targeted. Hidden reviews remain in the author's private history and can be restored without losing their verified purchase association.

### Step 9 · Signup verification test audit


| Requirement | Branch status | Implementation | Direct evidence |
| --- | --- | --- | --- |
| Pending status, six digits including leading zeros, digest storage, no tokens or OTP in responses | Done | [model](../app/models.py), [issuance](../app/auth/service.py) | [test_signup_otp](../tests/test_auth.py) for both roles |
| Correct, invalid, malformed, reused and cross-account codes | Done | [validation](../app/auth/schemas.py), [verification](../app/auth/service.py) | [test_signup_otp, test_otp_isolation](../tests/test_auth.py) |
| Expiry, five failures, correct fifth guess, replacement and 60-second cooldown | Done | [service](../app/auth/service.py) | [test_otp_limits, test_otp_isolation](../tests/test_auth.py) cover 59/60 and 599/600 seconds |
| Simultaneous verification, wrong guesses and resends | Done | [account row lock](../app/auth/repository.py) | [test_otp_race](../tests/test_otp_concurrency.py) using PostgreSQL |
| Pending login, refresh, recovery and protected routes | Done | [auth service](../app/auth/service.py) | [test_signup_otp, test_unverified_grants, test_pending_recovery](../tests/test_auth.py) |
| Role isolation and session revocation | Done | [role dependencies](../app/auth/router.py) | [test_route_roles, test_login_roles, test_rotation, test_logout, test_reset](../tests/test_auth.py) |
| Rate limits, development console and delivery failure | Done | [auth router](../app/auth/router.py) | [test_local_quota, test_redis_quota, test_signup_delivery](../tests/test_security.py), [test_otp_no_provider](../tests/test_auth.py) |
| Six boxes, paste, backspace, error recovery, early resend, pending login redirect and verified login | Done | [verification form](../frontend/VerifyEmail.tsx), [routing](../frontend/main.tsx) | [customer and admin Mailpit browser journeys](../frontend/signup.browser.mjs) |

Run the integration job in [quality.yml](../.github/workflows/quality.yml) for isolated PostgreSQL, Redis and Mailpit. Production email setup is pending. The browser test uses local inboxes exclusively.
