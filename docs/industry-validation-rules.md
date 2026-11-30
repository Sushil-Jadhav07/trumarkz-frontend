# Organization industry: web rules, staging setup and joint checks

Date: 2026-11-30. For: backend and web developers. Status: web changes done, **not deployed**;
signed-in staging checks **not run** (no staging address yet). The latest backend handoff document
still has to be compared with this note.

## Rules the web app follows

| `service_type` | Profile industry list | New Batch and wizard steps |
|---|---|---|
| `human` | Active **Human** list | Human flow with `batch_industry_type` |
| `product` | Active **Product** list (the list Product and Warranty batches use) | Product flow, starting at **Service**; the saved Product industry is reused, never asked again |
| empty | None: choose and save Human or Product first | Both cards, and every Human or Product step, ask for it in Profile. Existing batches stay open |

- These apply to Profile, onboarding and SuperAdmin create and edit.
- A saved industry is kept, supported or not. An update sends `industry_type` only when a different
  value is picked.
- Onboarding asks for the service type only when none is saved, and then sends `service_type` and
  `industry_type` together.
- New Batch always reads `/auth/me` fresh and follows the saved service type.

## `/auth/me` states

| `industry_type_status` | Web behaviour |
|---|---|
| `supported`, `mapped` | Uses `batch_industry_type` for the check list and uploads |
| `unsupported`, `unset` | Shows `industry_type_message` with a Profile link |
| `service_type_unset` | Shows the message and a Profile link; no flow starts |
| `not_applicable` | Human flow only: a Product organization goes to the Product flow. The Product flow needs `batch_industry_type` (see below) |
| All three `null`, Human organization | Retryable configuration error; no request to change the industry |

The saved `service_type` is checked as well: empty is treated as `service_type_unset`, `product` as
`not_applicable`. The web app has no Technology → IT mapping.

## Product organizations

- The Product industry is chosen **once in Profile** (or onboarding, or SuperAdmin) from the active Product list.
  A saved value that is not on that list (for example `Healthcare`) is kept and never rewritten; the
  organization is asked to update it, and unrelated Profile edits still save.
- New Batch reads `/auth/me` fresh and uses **`batch_industry_type`** (status `supported` or `mapped`). The web
  app looks that name up in the active Product list (`GET /verification/industry-types?entity_type=product`)
  for its `warranty_support`, fills the wizard and opens **Service**. It never maps or guesses
  (`Healthcare` is not turned into `Healthcare Products`).
- There is no Sector step: Service → Verifications → Template → Data → Costing → Batch (Warranty: Service →
  Template → Data → Costing → Batch). `/org/product/sector` resolves the saved industry and redirects to
  Service; the picker is never shown.
- `unset`, `unsupported`, `service_type_unset`: the backend message and a Profile link. A failed profile or list
  request, or `batch_industry_type` missing for a Product organization (a backend that does not return it yet):
  a Retry, never a guess.
- Checks, Excel and document uploads and Warranty use that one industry (`industry_type` on the upload,
  `industry_type` list on the checks request, `warranty_support` for Warranty).
- A draft is kept while it still fits. If the industry changes, the selected checks and the prepared data are
  cleared; if Warranty is no longer offered, the Warranty selection is cleared. The user is told why.

## Re-check before submission

A fresh `GET /auth/me` precedes each of these requests:
`POST /verification/bulk-upload`, `/verification/bulk-upload/documents`,
`/verification/upload/ocr-photo`, `/verification/humans/upload-doc`,
`/verification/products/warranty-reserve-serials`, `/verification/bulk-upload/products` and the
warranty upload.

| Result of the check | Behaviour |
|---|---|
| Same account, service type and batch industry (including `Technology` now saved as `IT`; for Product, the same `batch_industry_type`) | Sent |
| Account, service type or `batch_industry_type` differs, or the industry became unusable | Not sent; explained; Continue opens the right step |
| The check fails, or the three fields are `null` for a Human organization | Not sent; Retry |

Field corrections to records that already exist are not re-checked one by one. When an earlier,
partly saved attempt is resumed, the check runs once before anything more is written.

## Running the web app against staging

1. Copy `.env.staging.example` to `.env.staging.local` and fill in the staging addresses.
2. `npm run dev:staging` (http://localhost:5173), or `npm run build:staging` (output `dist-staging/`).

Staging refuses to start if an address is missing or is a known production address. If the API
returns a Google sign-in address that comes back to production, the sign-in is blocked.

The backend developer needs to supply or confirm:

1. Staging API address, and the commit deployed there.
2. CORS for `http://localhost:5173`.
3. On staging, every address the backend writes uses the staging web app, not production: Google
   sign-in redirect, email links, certificate and sharing links, upload links.
4. The statuses above, and that `PATCH /auth/me` and `POST /auth/onboarding` accept `service_type`
   and `industry_type` in one request.
5. Test accounts: Human, Product, one with no service type, one each with a saved `Technology`,
   `Logistics & Transportation` and `Education`, and a SuperAdmin.
6. Test-mode integrations (verifiers, email, SMS, certificate issue), because creating a batch can
   start real work.
7. Separate data and file storage from production.

## Signed-in checks on staging (all: not run)

Confirm each save or submission by reading the record back.

| # | Check | Expected result |
|---|---|---|
| 1 | Human: change industry, open New Batch at once | New `batch_industry_type` used |
| 2 | Refresh; log out and in | Same saved values and status |
| 3 | Saved `Technology` (Human) | Batch allowed with `IT` |
| 4 | Saved `Logistics & Transportation`, `Education` | Message shown; blocked; value unchanged |
| 5 | No service type: New Batch both cards, Product step address, old `/org/product/sector` link, existing batches | Prompted; batches open |
| 6 | No service type: Profile saves the type, then the industry | Read back as chosen |
| 7 | Excel upload; document upload (Single and Bulk tabs, with a photo) | Accepted; read back with the same industry, records and photos |
| 8 | Change industry in a second window, then submit | Nothing created; explained |
| 9 | Sign in as another account in a second window, then submit | Nothing created for either account |
| 10 | Human and Product onboarding, with and without a saved type | Read back as chosen |
| 11 | Human and Product Profile saves, including an unrelated field | Saved; industry unchanged unless picked |
| 12 | Product saves a Product industry; a legacy value such as `Healthcare` keeps its value and shows the Profile message | Read back as chosen; legacy value not overwritten |
| 13 | SuperAdmin create and edit, all three service type cases | Same rules; saved values kept |
| 14 | Product batch; Warranty reservation and upload | Created, listed, details and documents read back |
| 15 | Existing batches, including legacy industries | List and detail unchanged |

## Separate issue, not changed here

No screen calls `POST /verification/single/human`. A single-record form remains in
`CreateBatch.jsx`; nothing opens it, and it would crash if opened (`selectedProductService` is not
defined). Its sibling bulk panels there are also unreachable and have no submission re-check. This
predates the industry work. Nothing was restored or removed.
