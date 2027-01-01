# 0044: Tokens, and accounts without email

**Status:** accepted, 2027-01-01

**Decision.** The refresh token is an `HttpOnly`, `SameSite=Strict` cookie that changes with every use. Using an old one
again ends the session. The access token lives in the page's memory for 30 minutes. Both are random and stored hashed,
so there is no signing key to lose, and a ban or sign-out works at once.

A name and a password are enough to register. An email is optional, never shown to others, and not verified, because
no mail service is configured.

**Consequences.** Client and server must be on the same site. A forgotten password cannot be reset yet; that needs a
mail provider.
