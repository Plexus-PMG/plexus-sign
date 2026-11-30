// Stamp a signer's signature + details onto an NDA template and append a signature certificate page.
// ONE implementation, used in two places with the SAME inputs so both copies are byte-identical in content:
//   - the signing page (sign.plexusmanagement.health) for the signer's instant download (pdf-lib from cdnjs)
//   - nda-process.mjs in GitHub Actions for the copy that is filed and emailed (pdf-lib from npm)
// Browser-safe: no Node imports. `PDFLib` is passed in (the pdf-lib namespace); bytes are Uint8Array.
// The template keeps Plexus's side pre-signed; only the RECEIVING PARTY column is filled here.
// Mirror: sign/stamp.mjs in Plexus-PMG/plexus-sign must stay identical to this file.

const SIG_MAX_H = 27;        // pt — the clear space above the signature rule is ~31pt
const SIG_PAD_X = 4;
const TEXT_SIZE = 10;

function fmtDateCT(d) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "long", day: "numeric" }).format(d);
}
function fmtStampCT(d) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" }).format(d);
}
function wrap(font, text, size, maxW) {
  const out = [];
  for (const para of String(text || "").split("\n")) {
    let line = "";
    for (const w of para.split(/\s+/)) {
      const t = line ? line + " " + w : w;
      if (font.widthOfTextAtSize(t, size) <= maxW || !line) line = t; else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out;
}

/**
 * @param PDFLib        the pdf-lib namespace ({ PDFDocument, StandardFonts, rgb })
 * @param templateBytes Uint8Array of the unsigned template (Plexus side already signed)
 * @param fields        { page, fields: { sig, and any of name|company|title|date: { x0, x1, lineY_pdf, line2? } }, labels?, counterparty?, retainedBy? } (pdf-lib coords, origin bottom-left)
 * @param sigPng        Uint8Array PNG of the signer's signature (transparent background)
 * @param values        { name, company, title, signedAt (Date) }
 * @param audit         { requestId, signerEmail, method ("drawn"|"typed"), userAgent, createdAt (Date), templateSha256, docTitle, entityName }
 * @returns Uint8Array  the completed PDF
 */
export async function stampNda(PDFLib, { templateBytes, fields, sigPng, values, audit }) {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const pdf = await PDFDocument.load(templateBytes);
  const page = pdf.getPages()[fields.page];
  const times = await pdf.embedFont(StandardFonts.TimesRoman);
  const helv = await pdf.embedFont(StandardFonts.Helvetica);
  const helvB = await pdf.embedFont(StandardFonts.HelveticaBold);
  const F = fields.fields;
  const black = rgb(0, 0, 0);

  // signature image: fit inside the rule's width and the clear space above it, sitting on the rule
  const img = await pdf.embedPng(sigPng);
  const maxW = F.sig.x1 - F.sig.x0 - 2 * SIG_PAD_X;
  const scale = Math.min(SIG_MAX_H / img.height, maxW / img.width);
  const w = img.width * scale, h = img.height * scale;
  page.drawImage(img, { x: F.sig.x0 + SIG_PAD_X, y: F.sig.lineY_pdf + 1.5, width: w, height: h });

  // A document may omit a field (e.g. the name is already printed) — then nothing is drawn for it. A field may carry
  // `line2: { x0, x1, lineY_pdf }`: text too wide for the first rule wraps onto the second (a two-line address).
  const put = (key, text) => {
    if (!text || !F[key]) return;
    const f = F[key], room = r => r.x1 - r.x0 - 2 * SIG_PAD_X;
    let lines = [String(text)];
    if (times.widthOfTextAtSize(lines[0], TEXT_SIZE) > room(f) && f.line2) {
      const w = wrap(times, lines[0], TEXT_SIZE, room(f));
      lines = [w[0], w.slice(1).join(" ")];
    }
    lines.forEach((t, i) => {
      const r = i === 0 ? f : f.line2;
      let size = TEXT_SIZE; while (size > 6 && times.widthOfTextAtSize(t, size) > room(r)) size -= 0.5;
      page.drawText(t, { x: r.x0 + SIG_PAD_X, y: r.lineY_pdf + 3, size, font: times, color: black });
    });
  };
  put("name", values.name);
  put("company", values.company);
  put("title", values.title);
  put("date", fmtDateCT(values.signedAt));

  // ---- signature certificate page ----
  const cert = pdf.addPage([612, 792]);
  let y = 740;
  const line = (label, text, opts = {}) => {
    const size = opts.size || 10;
    if (label) { cert.drawText(label, { x: 72, y, size, font: helvB, color: black }); }
    const lines = wrap(helv, text, size, 612 - 72 - 200);
    for (const l of lines) { cert.drawText(l, { x: 200, y, size, font: helv, color: black }); y -= size + 4; }
    y -= 4;
  };
  cert.drawText("Electronic Signature Certificate", { x: 72, y, size: 16, font: helvB, color: black }); y -= 26;
  cert.drawText(`${audit.entityName} — ${audit.docTitle}`, { x: 72, y, size: 10, font: helv, color: rgb(0.3, 0.3, 0.3) }); y -= 28;
  line("Signer", values.name);
  line("Email", audit.signerEmail);
  if (values.company) line((fields.labels && fields.labels.company) || "Company", values.company);
  if (values.title) line("Title", values.title);
  line("Signed", `${fmtStampCT(values.signedAt)}  (${values.signedAt.toISOString()} UTC)`);
  line("Method", audit.method === "typed" ? "Typed signature adopted by the signer" : "Signature drawn by the signer on a touch screen or with a pointer");
  line("Consent", "The signer confirmed: I agree to conduct this transaction electronically, I have read the agreement above, and I adopt the signature I have provided as my legally binding electronic signature.");
  line("Link issued", `${fmtStampCT(audit.createdAt)} to ${audit.signerEmail} (single-use link)`);
  line("Request ID", audit.requestId);
  line("Signer device", audit.userAgent || "(not recorded)");
  line("Template", `SHA-256 ${audit.templateSha256}`);
  line("Counterparty", fields.counterparty || `${audit.entityName}, signed in advance by Neil Sutaria, MD, Managing Member`);
  y -= 8;
  for (const l of wrap(helv, `This certificate is part of the signed document. The request record, the signature image and the timestamps above are retained by ${fields.retainedBy || "Plexus Management Group, LLC"}.` + " Signatures were executed electronically in accordance with the Texas Uniform Electronic Transactions Act and the federal ESIGN Act.", 9, 612 - 144)) {
    cert.drawText(l, { x: 72, y, size: 9, font: helv, color: rgb(0.3, 0.3, 0.3) }); y -= 13;
  }

  pdf.setTitle(`${audit.docTitle} — ${values.name}`);
  pdf.setProducer("Plexus Sign");
  pdf.setModificationDate(values.signedAt);
  return await pdf.save();
}
