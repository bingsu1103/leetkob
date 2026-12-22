# Browser sessions and account management

`POST /auth/sessions` accepts a JSON username and password. A successful response
is `201` with the account ID, role, display name, session expiration, and a
same-origin HttpOnly cookie. The session expires after eight hours. Production
cookies are Secure. `GET /auth/session` returns the same profile for an active
session. `DELETE /auth/session` revokes the current session and clears the cookie.
Session reads and credential responses use `Cache-Control: no-store`.

`POST /auth/activate` accepts a one-time activation code and a password of 12 to
128 characters, returning `204` on success. Codes expire after 24 hours. A
missing, expired or consumed code yields `401`. Sign-in gives the same problem
response for unknown accounts and incorrect credentials. Cookie-authenticated
writes require the application's origin. Sign-in and activation attempts have a
short rate limit per client address and return `429` when it is exceeded. The
API takes that address from the loopback reverse proxy's `X-Forwarded-For`.

Administrators use `GET /admin/accounts` to list accounts and
`POST /admin/accounts` with `username`, `displayName` and `role` to create one.
Creation returns the activation code once. The list accepts a `cursor` and
returns `{ items, nextCursor }`, without activation or password material.
`PATCH /admin/accounts/{accountId}` accepts `role`, `active`, or both. An
effective change revokes active sessions and records an audit entry.
`POST /admin/accounts/{accountId}/revoke-sessions` revokes sessions and
returns `204`. Non-administrators get `403`, unknown accounts get `404`, and
duplicate usernames get `409`. Errors use RFC 9457 Problem Details.

Existing PA#3 bearer authentication remains available in the deployment
configurations that already support it.
Cookie clients can send `X-Leetkob-Account` with the ID returned by the sign-in
profile. If the cookie does not authenticate that account, the request returns
`401` before reading or modifying protected resources.

`PUT /admin/accounts/{accountId}/legacy-identity` links an existing PA#3
identity with `{ legacyId }`. The linked account retains its account ID and
can access the same classes and attempts as the legacy identity. Duplicate
links and incompatible identities return `409`.
