---
name: hack-attack-surface-mapping
description: >-
  Draw a testable attack surface from one authorized target URL or one
  application. Use when the user says 攻击面, 供给面, 画攻击面, map the surface,
  application recon, find the business host, JS inventory, or when the only
  visible page is login. Derive hosts, APIs, keys, and the object graph from
  what the app already exposes. Do not open with directory brute or payload
  spray. Use when the user runs /attack-surface-mapping.
---

# Attack Surface Mapping

Given **one target** and **one application**, draw the surface from what that application already exposes. Then stop. Testing lives in other skills.

This skill is the fast path. Success is a portrait plus a host/API inventory plus a key table plus response-class labels plus an object graph. A probe count is not success.

Field patterns for where the rest of the surface actually lives: [SURFACE_PATTERNS.md](./SURFACE_PATTERNS.md).

## When

- A new URL, a new app, or "I only see a login page"
- Need to know **what** to test before loading injection / auth / upload skills
- The agent is about to brute directories, spray quotes, or expand to unrelated hosts

Do **not** use this skill to expand an organization-wide host universe. Map the current application cluster. Finish it. Then, if scope allows, take the next cluster.

Authorization and destruction bounds: [hack](hack-hack.md) start gate. Stay in scope.

## What must exist (not a file tree)

Before any vulnerability skill, these facts must be retrievable. Persist them in whatever the local workspace already uses for notes and evidence — an existing task folder, a proxy project, session notes, a ticket. Do not invent a new directory layout when one is already in play.

| Fact | Keep |
|---|---|
| Portrait | 3–5 sentences, not an essay |
| Hosts | Business hosts, gateways, API domains this app already named |
| Endpoints | Method, path, params, auth required? |
| Keys | Signing salt, ciphertext id + frontend pubkey, hidden/admin route, hardcoded demo account. Record `none` per row if absent |
| Response class | Login-gate / differential / unauthenticated exception |
| Object graph | list → detail → attachment / export / approval |

Requests, diffs, and screenshots stay where they were captured when that store is already the working set. Empty inventory plus "I will brute paths next" is a failed mapping.

## Fast path

```
Portrait
  → find the business plane (login is a shell)
  → inventory from the app (JS / traffic / docs), keys not just paths
  → classify responses
  → grow the object graph from responses
  → same-skin / same-gate collapse
  → surface-done → hand off
```

Do not insert directory brute, full-template scanning, or password spraying into this loop.

### 1. Portrait (mandatory, before any request spray)

Three to five sentences:

- Who uses this (consumer / merchant / operator)
- Core objects (order, ticket, coupon, document, tenant)
- Which fields hold money, privilege, or state
- What an unauthenticated caller can already touch

Cannot write it → capture one real page's traffic first. Do not scan into a blank portrait.

Mini-program, native app, GraphQL, WebSocket, batch export, agent-with-tools, template preview, file convert, command RPC: treat as **this site's surface**, not a sidenote.

### 2. Find the business plane

A login page is a shell. The surface is the post-login business host or the **same-host gateway behind the form**. Seeing a login page is not a reason to change assets.

Find the plane without logging in:

- Query: `service=` / `redirect_uri=` / `callback=` / `returnUrl=` / `jumpUrl=` / `next=`
- Client: `env.js` / `baseURL` / `apiHost` / `/prod-api` / `VUE_APP_*` / `REACT_APP_*`
- Transport: 302 `Location`, `X-Frame-Options: ALLOW-FROM`
- Naming: same-product `api` / `admin` / `gateway` / product host

Someone else's SSO / CAS / OAuth page: do not audit the identity product. Follow it back to **this** product's business plane. Criterion: the login page's owner is not this business.

Alive vs dead:

| Treat as alive | Treat as dead |
|---|---|
| 401, 403, login wall, admin challenge | Timeout, parking page, no business response |
| Management console challenge | Default CDN / empty static shell with no script |

Alive ≠ grind the form. Captcha OCR, slider farms, and login-box dictionaries are not mapping.

Form checks that are in-scope for mapping (once, then stop): empty password, skip-password step, extra fields on the login API (`tenant` / `corpId` / `moduleId`), business paths already visible next to the form (list / detail / stats). Username and password boxes are not business parameters.

### 3. Inventory from the application

**Frontend present:** open a business page → collect scripts (including async chunks and sourcemaps) → extract APIs **and keys** → capture traffic to fill gaps → persist endpoints and keys in the local evidence store.

JS extracts more than `/api/` paths. For each row, write the value or `none`:

| Extract | Why it is surface |
|---|---|
| `/api/` paths, RPC cmd numbers, GraphQL operations | Endpoint list |
| Signing salt, hardcoded key, `sign` that does not need a cookie | Replay without a session |
| Ciphertext id + frontend public key (`modulus` / JSEncrypt) | Neighbor-id is encryptable |
| Hidden / admin routes in the router, unpublished chunks | APIs the UI never shows |
| Hardcoded demo account, test tenant, experience entry | A key, not a login-form dictionary |
| Command / template / expression / file-convert / RPC-with-exec / agent tools | Execution plane; do not invent params if none exist |

**No frontend / JS blocked:** Swagger, OpenAPI, captured traffic, HTML inline, known gateway prefixes. Do not idle waiting for a full JS dump.

**Frontend present but inventory empty → directory brute** is forbidden.

Docs and debug planes, if this app already linked them: [api-recon-and-docs](hack-api-recon-and-docs.md). Exposed VCS / backups: [insecure-source-code-management](hack-insecure-source-code-management.md). Both are *this cluster's* extra planes, not a new search.

### 4. Classify responses before any probe

| Response | Class | Mapping action |
|---|---|---|
| One sentence "please log in" / `NotLogin`, no list / total / roster / detail | Login gate | Do not mark as an injection surface |
| Has list / total / business fields, even `total=0` | Differential | Keep on the test list |
| Error, 500, timeout, or length/timing off baseline | Differential | Keep; unstable diff → stop after one or two compares |
| Missing a parameter dumps a roster or detail | Unauthenticated exception | Highest-priority unauth surface |

An empty list is "structure returned, count is 0", not a login gate.

### 5. Object graph is surface

Identifiers in any field name (`id` / `userId` / `tenantId` / `fileKey` / `openid` / ciphertext PK) are surface.

Walk, and write it down:

```
list → detail → attachment / export / preview / approval
```

Parent authorized, child often not. After a list passes, the next surface is the attachment, not a new host.

Anything a response newly names — id, download URL, token, internal host, role field — goes onto **this site's** queue immediately. Do not drop it when changing pages.

### 6. Collapse same-skin and same-gate

Fingerprint-same (title, skeleton, build hash, API prefix, login chain): pick 2–3 representatives. Siblings only get a glance: new path / new port / another app / another `jump` / `service=` / `moduleId` business plane. No new plane → do not open a full matrix.

**Same-gate** (all four):

1. Business paths already extracted
2. Unauthenticated exceptions already probed
3. Remaining business endpoints return the **same login-code family**
4. No unauthenticated other-subject data, and no missing-param dump

Then stop this gate. Siblings with the same `baseURL` + same code: glance for new paths or a code change. Auth endpoints (issue session / reset / rebind / ticket-swap) still go on the list if present; they are not "please log in, so skip".

Same host is not same-skin. Extra paths on the same host always expand.

No business script, default server page, or leftover behind the same login-code family: falsify once and leave. Do not pad with a full matrix.

### 7. Surface-done (then hand off)

Mapping is done when:

1. Portrait exists, or this is recorded as a shell with no business object
2. Endpoint inventory exists (full or degraded); keys have values or `none` — in the local evidence store, not a prescribed path
3. Response classes labeled; unauthenticated exceptions ticked
4. Object graph recorded, or recorded as unlistable
5. Same-skin / same-gate leftovers glanced, not rematrixed
6. Auth endpoints listed if the inventory has issue-session / reset / rebind / ticket-swap / 2FA — listed, not yet exploited

Then load [hack](hack-hack.md) for effort order and the matching category skill. Do not start testing inside this file.

## Handoff

| Surface you drew | Load |
|---|---|
| Unauthenticated other-subject data, object ids | [auth-sec](hack-auth-sec.md), [idor-broken-object-authorization](hack-idor-broken-object-authorization.md) |
| Issue-session / reset / rebind / ticket-swap | [authbypass-authentication-flaws](hack-authbypass-authentication-flaws.md) |
| Differential filters, URL-fetch params, templates | [injection-checking](hack-injection-checking.md) |
| Upload / preview / convert | [upload-insecure-files](hack-upload-insecure-files.md) |
| Money / coupon / stock / approval | [business-logic-vuln](hack-business-logic-vuln.md) |
| REST / GraphQL / gateway docs | [api-sec](hack-api-sec.md) |
| Public middleware admin | [unauthorized-access-common-services](hack-unauthorized-access-common-services.md) |

## Anti-patterns

- Opening with directory brute or full-template scanning
- Grinding captcha / default passwords on login HTML
- Seeing a login page and changing assets
- Script extracted only paths; salts, ciphertext ids, hidden routes, demo accounts unread
- Treating 401 / 403 / login wall as dead
- Pouring a full matrix into the same login-code family
- Expanding to a new cluster while this application's live surface is unfinished
- Calling mapping "done" because the homepage returned 200
- Minting a new notes tree when the workspace or proxy project already holds the evidence


---

## 附: SURFACE_PATTERNS.md

# Surface Patterns

Use with `SKILL.md`. Each row is a field shape. Recognize it, write down where the rest of the surface lives, stop grinding the decoy. Exploitation is not this file.

## Shells and twins

| You see | The rest of the surface is | Stop grinding |
|---|---|---|
| Open page is login HTML, captcha, SSO button | `service=` / `redirect_uri=` / `baseURL` / 302 / same-product `api`/`admin`/`gateway`, or the **same-host** API behind the form | Captcha, slider, login-box dictionary. Seeing login ≠ change asset |
| Login page belongs to another product (SSO / CAS / OAuth / unified auth) | Follow the callback back to **this** business plane. Do not audit the identity product | The foreign login HTML itself |
| Frontend RPC sits under a logged-in prefix; the same gateway also has `n` / `unlogin` / `guest` | The unlogin twin of the same cmd / method | Treating the logged-in 401 as "no API" |
| Business frontend account CRUD returns login-gate; a separate identity subdomain speaks the same account API without a cookie | That identity host: list / generate / reset-pwd | Stopping at the business frontend 401 |
| SPA interceptor puts `User-Id` / `employeeId` in a header and treats it as the session | Unauthenticated roster of numeric ids + the "current user" info API with that header swapped | Assuming no session exists because there is no cookie |
| Management SPA only jumps to SSO; no password box on the page | Backend still exposing a password login API | OCR on the SSO page |

## Client-named planes

| You see | The rest of the surface is | Stop grinding |
|---|---|---|
| `env.js` / `baseURL` / `apiHost` / `/prod-api` / `VUE_APP_*` | That host is the API plane. Paths in chunks belong there, not on the login host | Dir-brute on the login host |
| Webpack / umi chunks, sourcemaps, router `hidden` / `admin` | APIs the UI never renders. Hit them directly | Only mapping visible menus |
| Mini-program / APP / H5 wall; packet has `appId`, gateway, client salt | Those values are **this site's** keys | Treating the H5 login wall as the whole product |
| GraphQL / WebSocket / upload / XML / deserialize already in the inventory | They stay on the list for this site | Pretending they are invisible because they are not the first test |

## Keys that are surface

| You see | The rest of the surface is | Stop grinding |
|---|---|---|
| Frontend salt; write or list APIs take `timestamp` / `sign` / `nonce` and no cookie | Replay with a self-computed sign. Contrast: other APIs still want a session | Copying the salt into a report and stopping |
| Detail id is long ciphertext; JS has `modulus` / `exponent` / JSEncrypt | Encrypt neighbor plaintext serials (or the page's hardcoded `userid`) and swap | Treating ciphertext as unguessable, skipping identifier-swap |
| Page hardcodes a demo account / test tenant / experience entry | Use it as a key | Equating this with a login-form dictionary |
| Landing page / ops JSON has `skipPath` / `jumpUrl` whose query already carries a session-like token | That token against `me` / `info` | Only reading the CMS copy |
| Docs, demo zip, official HTML, or bundled JS contain a full app secret (not a placeholder) | The token-exchange or production-sign API named next to it | Filing the string as "info leak" without a plane to use it on |
| `getUploadSign` / STS / object `key` in the client | Storage list / overwrite / sibling bucket — not "upload works" | Stopping at store-and-download |

## Responses that grow the graph

| You see | The rest of the surface is | Stop grinding |
|---|---|---|
| List or detail succeeded | Same object's attachment, export, preview, approval. Parent auth often does not cover the child | Changing hosts after the list |
| Response newly names an id, download URL, token, internal host, role field | **This site's** queue, immediately | Treating them as log noise |
| Public list is filtered to published; detail / hidden tab / preview / export uses the same business id | The unpublished / internal body on that same id | Believing the list is the whole catalog |
| Fill-form / quiz model endpoint; schema includes standard answers or internal stems | The schema and sample-image preview, not the form title | Stopping at the public form chrome |
| Short-link resolver 302s; landing query has phone / name / amount | The resolver path + a short dictionary, not the welcome HTML | Homepage 302 to official site as "no surface" |

## Collapse, do not rematrix

| You see | The rest of the surface is | Stop grinding |
|---|---|---|
| Same title, skeleton, build hash, API prefix, login chain | 2–3 representatives. Siblings: only new path / port / app / `jump`/`service=`/`moduleId` plane | Full matrix on every mirror |
| Business paths extracted; unauth exceptions probed; remaining endpoints share one login-code family | Auth endpoints if present (session / reset / rebind / ticket-swap). Siblings: glance for new path or code change | Quotes on "please log in"; a new thread per leftover host |
| 403 + no business script + default server page | One-shot falsify; no business plane | Padding with a full injection matrix on the empty shell |

## Docs, debug, storage — only if this app already pointed here

| You see | The rest of the surface is | Stop grinding |
|---|---|---|
| Client or robots names Swagger / OpenAPI / `actuator` / `mappings` | Those JSON planes, including hidden routes in `mappings` | Full-template scanning as a substitute for the app inventory |
| `.git` / backup / `.env` linked from this host | History + secrets as a **new list of planes**, not a finding by itself | Reporting "`.git` reachable" and moving on |
| Object-storage sign proxy (`/api/storage/sign` or kin) with a `key` query | `key=/` list, then business prefixes from that list | Treating 403 on one key as "storage is closed" |
