// Internal ops tool for cancelling a ZentrumHub booking - not public, not
// linked anywhere on the site. There's no customer-facing "manage my
// booking" self-service flow (that's a separate, much bigger feature, not
// built yet); this is the API Jack's team calls directly (e.g. via curl or
// Postman) when a customer asks to cancel.
//
// Follows ZentrumHub's own certification guidance for this flow: check the
// current booking status first, look up the cancellation fee (best effort -
// their own wording calls this "ideal", not mandatory, so a failure here
// doesn't block the actual cancellation), then cancel, and alert Jack by
// email if anything about the cancellation itself fails.
//
// There's no database in this project recording each booking's original
// search-time correlationId, so this can't literally "copy" that historical
// value the way ZentrumHub's guidance describes. Instead it mints one fresh
// correlationId for this cancellation transaction and reuses it across all
// three calls below, which satisfies the same underlying guideline (one id
// per transaction, present on every request) without a database to back it.
const ALLOWED_ORIGINS = [];

async function notifyJack(subject, fields) {
  if (!process.env.RESEND_API_KEY) return;

  const rows = Object.keys(fields).map(function (key) {
    return (
      '<tr><td style="padding: 8px 12px; border-top: 1px solid #e5ddc9; color: #6f6656; vertical-align: top;">' + key + '</td>' +
      '<td style="padding: 8px 12px; border-top: 1px solid #e5ddc9;">' + String(fields[key] == null ? "" : fields[key]) + '</td></tr>'
    );
  }).join("");
  const html =
    '<div style="font-family: Georgia, serif; max-width: 600px; margin: 0 auto; color: #201c14;">' +
      '<h2 style="margin: 0 0 16px;">' + subject + '</h2>' +
      '<table style="width: 100%; border-collapse: collapse;">' + rows + '</table>' +
    '</div>';

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.RESEND_API_KEY },
      body: JSON.stringify({ from: "365 Travel Bookings <bookings@365travel.co>", to: "info@365travel.co", subject: subject, html: html }),
    });
    if (!res.ok) {
      const body = await res.text().catch(function () { return ""; });
      console.error("cancel-booking notifyJack failed: " + res.status + " " + body.slice(0, 300));
    }
  } catch (err) {
    console.error("cancel-booking notifyJack threw: " + (err && err.message));
  }
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin;
  res.setHeader("Vary", "Origin");
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed." });
    return;
  }

  if (!process.env.CANCEL_API_SECRET) {
    res.status(503).json({ error: "Cancellations aren't set up yet." });
    return;
  }
  const providedSecret = req.headers["x-cancel-secret"];
  if (providedSecret !== process.env.CANCEL_API_SECRET) {
    res.status(401).json({ error: "Not authorised." });
    return;
  }

  const body = req.body || {};
  const bookingId = body.bookingId ? String(body.bookingId) : "";
  if (!bookingId) {
    res.status(400).json({ error: "Missing bookingId." });
    return;
  }

  const apiKey = process.env.ZENTRUMHUB_API_KEY;
  const accountId = process.env.ZENTRUMHUB_ACCOUNT_ID;
  const channelId = body.channelId ? String(body.channelId) : process.env.ZENTRUMHUB_CHANNEL_ID;
  const correlationId = "cancel-" + bookingId + "-" + Date.now();
  const headers = { "Content-Type": "application/json; charset=utf-8", accountId, apiKey, "customer-ip": "127.0.0.1", correlationId };

  let hotelBooking = null;
  try {
    const detailsRes = await fetch("https://nexus.prod.zentrumhub.com/api/hotel/getBookingDetails", {
      method: "POST", headers: headers, body: JSON.stringify({ channelId: channelId, bookingId: bookingId }),
    });
    if (detailsRes.ok) {
      const details = await detailsRes.json();
      hotelBooking = details && details.hotelBooking;
    }
  } catch (err) {
    // Non-fatal - we can still attempt the cancel itself without this.
  }

  if (hotelBooking && (hotelBooking.bookingStatus === "Cancelled" || hotelBooking.bookingStatus === "CancellationPending")) {
    res.status(200).json({ alreadyCancelled: true, bookingStatus: hotelBooking.bookingStatus, bookingId: bookingId });
    return;
  }

  // Cancellation fee lookup is "ideal" per ZentrumHub's own guidance, not
  // mandatory - best effort only, so a failure here doesn't block cancelling.
  let fee = null;
  try {
    const feeRes = await fetch(
      "https://nexus.prod.zentrumhub.com/api/hotel/bookingcancellationFee?" + new URLSearchParams({ id: bookingId, timestamp: String(Date.now()) }).toString(),
      { method: "GET", headers: headers }
    );
    if (feeRes.ok) fee = await feeRes.json();
  } catch (err) {
    // Non-fatal, see comment above.
  }

  let cancelRes, cancelData;
  try {
    cancelRes = await fetch("https://nexus.prod.zentrumhub.com/api/hotel/booking/" + encodeURIComponent(bookingId) + "/cancel", {
      method: "POST", headers: headers,
    });
    cancelData = await cancelRes.json().catch(function () { return {}; });
  } catch (err) {
    cancelRes = null;
    cancelData = { error: { message: err && err.message } };
  }

  const cancelSucceeded = Boolean(cancelRes && cancelRes.ok && cancelData.bookingStatus !== "CancellationFailed" && !cancelData.error);

  if (!cancelSucceeded) {
    await notifyJack("Cancellation failed - needs manual follow-up", {
      bookingId: bookingId, requestedBy: body.requestedBy || "(not given)",
      totalFee: fee && fee.totalFee != null ? fee.totalFee + " " + (fee.currency || "") : "(couldn't check)",
      detail: JSON.stringify(cancelData).slice(0, 500),
      note: "The automated cancellation didn't go through. Please cancel this directly with ZentrumHub support and confirm with the customer.",
    });
  }

  res.status(cancelSucceeded ? 200 : 502).json({
    success: cancelSucceeded,
    bookingId: bookingId,
    bookingStatus: cancelData.bookingStatus || null,
    providerCancellationNumber: cancelData.providerCancellationNumber || null,
    hotelCancellationNumber: cancelData.hotelCancellationNumber || null,
    fee: fee ? { totalFee: fee.totalFee, agencyFee: fee.agencyFee, providerFee: fee.providerFee, currency: fee.currency } : null,
    detail: cancelSucceeded ? null : cancelData,
  });
};
