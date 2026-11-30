# Plexus Sign — Plexus e-signature page + dashboard

Live at **https://sign.plexusmanagement.health** (GitHub Pages, this repo, branch `main`). A DocuSign-style signing
page for Plexus agreements (the Plexus NDA; one-off contracts such as a physician agreement). Static HTML; no server of our own and nothing on Neil's Macs.

How it works
- A request is created by the **NDA — send signing link** workflow in `Plexus-PMG/plexus-backups` (private). The
  request doc (`nda_requests/{token}` in Firebase project `plexus-tracker`) carries the agreement text, the template PDF
  and the field coordinates, so this page has no per-document config.
- The signer opens `/?t=<token>`, reads the agreement, fills name/company/title, draws or types a signature, consents,
  and taps **Adopt and sign**. The page writes `status: signed` (+ signature PNG, server timestamp) — the only write
  the Firestore rules allow an unauthenticated visitor, and only once.
- The page immediately builds the signer's copy on-device with `stamp.mjs`; the **NDA — file + email** workflow
  (every 10 min) builds the filed original with the SAME `stamp.mjs`, commits it to plexus-backups `nda/signed/` and
  emails both parties from noreply@plexusmanagement.health.

Dashboard — **https://sign.plexusmanagement.health/admin.html** (owner login, same as the pay tracker)
- Lists every request with its state (link not sent / waiting / signed / copy not emailed / completed / expired /
  cancelled), creates new requests from the published documents (`nda_docs/{id}`, written by the filing workflow from
  `plexus-backups/nda/docs/`), copies the link or opens a ready-made email, marks hand-sent links and copies, cancels a
  request, and opens the signed PDF (`nda_pdfs/{token}`). The banner reads `nda_meta/status`: when the filing job last
  ran and whether the Plexus mailbox can send.
- A document may set `ui` (hide name/title fields, relabel the third field, its own consent text) and `onlyFor`
  (a contract written for one person can only be sent to that person).

Rules
- `stamp.mjs` here must stay byte-identical to `plexus-backups/nda/stamp.mjs` (`cp ../backups/nda/stamp.mjs stamp.mjs`).
- Firestore rules live in `plexus-backups/firestore.rules` (deploy-rules workflow); the `nda_requests` block is what
  makes this page safe to serve publicly: GET only on a live pending request, never LIST, one constrained update.
- No PHI touches this page or these requests (the NDA itself says none is exchanged under it).
