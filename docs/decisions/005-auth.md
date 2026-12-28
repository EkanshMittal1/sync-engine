# Authentication

All five routes under /api/v1/auth use the Chapter 6 schemas and error envelope.
Registration hashes before starting the write transaction. The unique email
constraint resolves simultaneous registrations. A session and its audit event
commit together before the cookie is issued. Unknown emails take the same
Argon2id verification path using a process-local dummy hash. Credential failures
share status, code and message. Each response keeps its own server request ID.

The browser receives an opaque 32-byte random value encoded as base64url.
PostgreSQL stores only its SHA-256 digest. Session lookup checks both expiration
windows and updates last_seen_at using a conditional write at most once per
minute. Login always issues a new token. The default lifetime is seven days with
a 24-hour idle window. Use sid for local HTTP and __Host-sid with Secure for
production. Both cookies are HttpOnly, SameSite=Lax and scoped to / without Domain.

Successful operations record auth.register, auth.login, auth.logout and
auth.logout-all with the actor ID and empty metadata. No credentials or
document contents are included. The existing audit schema permits a null
document ID. No migration is needed.

## Infrastructure boundary

Fastify rate-limit uses the Chapter 9.4 per-instance memory fallback. Limits
reset on restart and do not span replicas. Before scaling, connect the shared
Redis store and namespace each counter separately. Registration permits five
requests per IP per hour. Login checks 20 per IP per minute, then five per
IP and normalized email per minute. Authenticated calls share the default
120 per user per minute. Logout-all additionally allows five per user per hour.

Logout deletes session rows transactionally. After commit the optional
publishRevocation dependency receives session.revoked or user.revoked.
Publisher errors are logged without undoing revocation. The current API
runs without a Redis publisher. Cross-instance notifications and the S5
socket-close deadline require the later Redis and WebSocket phases.
The next HTTP session check observes a committed revocation immediately.
