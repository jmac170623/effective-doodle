// Stripe calls this directly (not the browser) the moment a payment actually
// succeeds, so it's the source of truth - unlike the success page, which a
// customer could close before it loads. Needs the raw request body to verify
// Stripe's signature, hence bodyParser is disabled below.
//
// On a successful payment this now calls ZentrumHub's real Book API (bookinit
// -> book -> getBookingDetails, per the confirmed Postman schema and the
// account's own guidance that our side must pull booking status rather than
// wait on a push). If that automated booking fails for any reason - the
// supplier has bookings disabled, a card is required and we don't hold one,
// a genuine provider error - we fall back to the same "please book this
// manually" email to Jack this always used, so a failure here never means a
// paid booking silently vanishes.
//
// Both Jack's internal booking notifications and the customer's own
// confirmation email go through Resend (RESEND_API_KEY) - formsubmit.co was
// tried first for Jack's notifications, but its Cloudflare bot-challenge
// blocks server-to-server requests like this one.
module.exports.config = { api: { bodyParser: false } };

function buffer(req) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    req.on("data", function (chunk) { chunks.push(chunk); });
    req.on("end", function () { resolve(Buffer.concat(chunks)); });
    req.on("error", reject);
  });
}

// Sends Jack's internal booking notifications via Resend rather than
// formsubmit.co. formsubmit.co's Cloudflare bot-challenge blocks server-to-
// server requests like this one (no browser/referer), confirmed in
// production (a 403 "Just a moment..." challenge page) - Resend has no such
// barrier and its domain is already verified for this project.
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
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + process.env.RESEND_API_KEY,
      },
      body: JSON.stringify({
        from: "365 Travel Bookings <bookings@365travel.co>",
        to: "info@365travel.co",
        subject: subject,
        html: html,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(function () { return ""; });
      console.error("notifyJack failed: " + res.status + " " + body.slice(0, 300));
    }
  } catch (err) {
    // Non-fatal: the payment (and, where it succeeded, the booking) already
    // happened either way. A failed notification shouldn't cause Stripe to
    // retry this webhook.
    console.error("notifyJack threw: " + (err && err.message));
  }
}

function splitName(fullName) {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  const first = parts.shift() || "Guest";
  const last = parts.join(" ") || "Guest";
  return { first: first, last: last };
}

function formatDateLong(iso) {
  const d = new Date(iso + "T00:00:00Z");
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

// No-op until Jack sends a Resend API key - see the file-level comment above.
// Built ahead of time so wiring it in later is just setting the env var.
async function sendCustomerConfirmationEmail(details) {
  if (!process.env.RESEND_API_KEY) return;

  const html =
    '<div style="font-family: Georgia, serif; max-width: 560px; margin: 0 auto; color: #201c14;">' +
      '<div style="background: #14181f; padding: 28px 32px; border-radius: 12px 12px 0 0;">' +
        '<span style="color: #b6904f; font-size: 1.3rem; font-weight: bold;">365 Travel</span>' +
      '</div>' +
      '<div style="background: #f8f5ef; padding: 32px; border-radius: 0 0 12px 12px; border: 1px solid #e5ddc9; border-top: none;">' +
        '<h1 style="font-size: 1.4rem; margin: 0 0 8px;">Your booking is confirmed</h1>' +
        '<p style="color: #6f6656; margin: 0 0 24px;">Booking reference: <strong>' + details.bookingId + '</strong></p>' +
        '<table style="width: 100%; border-collapse: collapse;">' +
          '<tr><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; color: #6f6656;">Hotel</td><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; text-align: right;">' + details.hotelName + '</td></tr>' +
          '<tr><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; color: #6f6656;">Room</td><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; text-align: right;">' + details.roomName + '</td></tr>' +
          '<tr><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; color: #6f6656;">Check-in</td><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; text-align: right;">' + formatDateLong(details.checkIn) + '</td></tr>' +
          '<tr><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; color: #6f6656;">Check-out</td><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; text-align: right;">' + formatDateLong(details.checkOut) + '</td></tr>' +
          '<tr><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; color: #6f6656;">Guests</td><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; text-align: right;">' + details.guestsLabel + '</td></tr>' +
          '<tr><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; color: #6f6656;">Amount paid</td><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; text-align: right; font-weight: bold;">' + details.amountPaid + '</td></tr>' +
          (details.hotelConfirmationNumber
            ? '<tr><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; color: #6f6656;">Hotel confirmation no.</td><td style="padding: 10px 0; border-top: 1px solid #e5ddc9; text-align: right;">' + details.hotelConfirmationNumber + '</td></tr>'
            : '') +
        '</table>' +
        '<p style="margin-top: 28px; color: #6f6656; font-size: .9rem;">Need help with this booking? Just reply to this email, or reach us at info@365travel.co.</p>' +
      '</div>' +
    '</div>';

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + process.env.RESEND_API_KEY,
      },
      body: JSON.stringify({
        from: "365 Travel <bookings@365travel.co>",
        to: details.to,
        subject: "Your booking is confirmed: " + details.hotelName,
        html: html,
      }),
    });
    const body = await res.text().catch(function () { return ""; });
    if (!res.ok) {
      console.error("sendCustomerConfirmationEmail failed: " + res.status + " " + body.slice(0, 300));
    } else {
      console.log("sendCustomerConfirmationEmail sent to " + details.to + ": " + body.slice(0, 200));
    }
  } catch (err) {
    console.error("sendCustomerConfirmationEmail threw: " + (err && err.message));
  }
}

// Best-effort: a logged-in guest's "My Bookings" page is a convenience, not
// part of the actual booking - this must never block or fail the real
// ZentrumHub booking above it. Uses plain fetch against Supabase's REST API
// rather than adding the supabase-js dependency for one write. on_conflict
// upserts on stripe_session_id so a Stripe webhook retry updates the same
// row instead of creating a duplicate.
async function saveBookingRecord(session, m, result, customerEmail, status) {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  const row = {
    user_id: m.userId || null,
    email: customerEmail || "",
    stripe_session_id: session.id,
    booking_ref_id: result.bookingId ? String(result.bookingId) : null,
    confirmation_number: result.hotelConfirmationNumber || result.providerConfirmationNumber || null,
    status: status,
    hotel_id: m.hotelId || null,
    hotel_name: m.hotelName || null,
    room_name: m.roomName || null,
    check_in: m.checkIn || null,
    check_out: m.checkOut || null,
    total_amount: (session.amount_total || 0) / 100,
    currency: String(session.currency || "").toUpperCase(),
  };
  try {
    const res = await fetch(process.env.SUPABASE_URL + "/rest/v1/bookings?on_conflict=stripe_session_id", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: "Bearer " + process.env.SUPABASE_SERVICE_ROLE_KEY,
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(row),
    });
    if (!res.ok) {
      const body = await res.text().catch(function () { return ""; });
      console.warn("saveBookingRecord " + session.id + ": " + res.status + " " + body.slice(0, 300));
    }
  } catch (err) {
    console.warn("saveBookingRecord " + session.id + " threw: " + (err && err.message));
  }
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

// ZentrumHub's sandbox has repeatedly hung (not errored - just never
// responded) rather than failed fast. Without a hard per-call timeout, a
// single stuck fetch silently eats the whole 30s Vercel budget before this
// function's own try/catch ever gets a turn, which skips the "email Jack to
// book manually" fallback below entirely - the one thing that's supposed to
// catch exactly this kind of failure. This makes a hang behave like any
// other provider error instead: fast, caught, and reported.
function fetchWithTimeout(url, opts, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, timeoutMs);
  return fetch(url, Object.assign({}, opts, { signal: controller.signal }))
    .finally(function () { clearTimeout(timer); });
}

// Terminal states per ZentrumHub's BookingStatus enum - once we see one of
// these there's no point polling further.
const BOOKING_CONFIRMED = ["Confirmed"];
const BOOKING_TERMINAL_FAILED = ["Failed", "Cancelled", "CancellationFailed"];

async function bookWithZentrumHub(session, m) {
  const startedAt = Date.now();
  const apiKey = process.env.ZENTRUMHUB_API_KEY;
  const accountId = process.env.ZENTRUMHUB_ACCOUNT_ID;
  const channelId = process.env.ZENTRUMHUB_CHANNEL_ID;
  // Carried from search through rooms&rates and checkout, so one guid
  // persists start to finish per ZentrumHub's own guideline. Only an old
  // session minted before this existed would fall back to a fresh one.
  const correlationId = (m.correlationId && String(m.correlationId)) || ("book-" + session.id);
  const customer = session.customer_details || {};
  const address = customer.address || {};
  // The payer (Stripe's billing name) and the lead guest can be different
  // people, e.g. a parent paying for their adult child's room.
  const payerName = splitName(customer.name);
  const leadParts = String(m.leadGuest || "").split("|");
  const leadName = leadParts[0] && leadParts[1] ? { first: leadParts[0], last: leadParts[1] } : payerName;

  const numOfAdults = Math.max(1, parseInt(m.numOfAdults, 10) || 1);
  let childAges = [];
  try { childAges = JSON.parse(m.childAges || "[]"); } catch (err) { childAges = []; }
  // Names for everyone after the lead guest, in the order the site asked for
  // them: extra adults first, then children. New sessions send one metadata
  // key per guest (guest_1, guest_2, ...); older sessions sent one JSON list.
  let extraGuests = [];
  Object.keys(m).filter(function (k) { return /^guest_\d+$/.test(k); })
    .sort(function (a, b) { return parseInt(a.slice(6), 10) - parseInt(b.slice(6), 10); })
    .forEach(function (k) {
      const parts = String(m[k]).split("|");
      extraGuests[parseInt(k.slice(6), 10) - 1] = { firstname: parts[1] || "", lastname: parts[2] || "" };
    });
  if (!extraGuests.length) {
    try { extraGuests = JSON.parse(m.extraGuests || "[]"); } catch (err) { extraGuests = []; }
  }

  // Guest 1 is the lead guest named on the site's review step (falling back
  // to the payer's billing name). Everyone else is named on that step too;
  // only the lead guest's contact details are collected, on Stripe. Any
  // missing name falls back to the lead guest's.
  const guests = [{
    type: "Adult", title: "Mr", firstname: leadName.first, lastname: leadName.last,
    age: 30, email: customer.email || "",
  }];
  for (let i = 1; i < numOfAdults; i++) {
    const g = extraGuests[i - 1] || {};
    guests.push({
      type: "Adult", title: "Mr", firstname: g.firstname || leadName.first, lastname: g.lastname || leadName.last,
      age: 30, email: customer.email || "",
    });
  }
  childAges.forEach(function (age, i) {
    const g = extraGuests[(numOfAdults - 1) + i] || {};
    guests.push({
      type: "Child", title: "Mstr", firstname: g.firstname || leadName.first, lastname: g.lastname || leadName.last,
      age: age, email: customer.email || "",
    });
  });

  const billingContact = {
    title: "Mr", firstName: payerName.first, lastName: payerName.last, age: 30,
    contact: {
      phone: customer.phone || "",
      email: customer.email || "",
      address: {
        line1: address.line1 || "", line2: address.line2 || "",
        city: { name: address.city || "" },
        state: { name: address.state || "" },
        country: { name: address.country || "", code: address.country || "" },
        postalCode: address.postal_code || "",
      },
    },
  };

  const bookBody = {
    rateIds: [m.rateId],
    bookingRefId: session.id,
    specialRequests: [],
    roomsAllocations: [{ roomid: m.roomId, rateid: m.rateId, guests: guests }],
    billingContact: billingContact,
  };

  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    accountId, apiKey, "customer-ip": "127.0.0.1", correlationId,
  };
  const base = "https://nexus.prod.zentrumhub.com/api/hotel/" + encodeURIComponent(m.hotelId) + "/" + encodeURIComponent(m.token);

  // Pricing is mandatory before booking (ZentrumHub's own certification
  // requirement) - not best-effort. It's also the authoritative place to
  // check cardRequired/depositRequired/guaranteeRequired/passport-PAN flags
  // for this exact rate, and to pick up a price change since rooms&rates.
  // (If recommendationId is ever missing for a genuinely bookable rate -
  // shouldn't happen, but we don't control that mapping - we can't call
  // this endpoint at all, so we proceed without it rather than fail a
  // booking over data we have no way to obtain.)
  let priceChangeNote = null;
  if (m.recommendationId) {
    let priceRes, priceData;
    try {
      priceRes = await fetchWithTimeout(base + "/price/recommendation/" + encodeURIComponent(m.recommendationId), { method: "GET", headers: headers }, 8000);
      priceData = await priceRes.json().catch(function () { return {}; });
    } catch (err) {
      return { success: false, stage: "pricing", detail: { message: err && err.message } };
    }
    if (!priceRes.ok) {
      return { success: false, stage: "pricing", detail: priceData };
    }

    const priceRate = ((priceData.hotel && priceData.hotel.rates) || []).find(function (r) { return String(r.id) === String(m.rateId); });
    if (priceRate) {
      // These need data we don't currently collect anywhere (a card on file,
      // a deposit instrument, a guarantee, passport/PAN details) - safer to
      // fall back to a manual booking with a clear reason than attempt one
      // the supplier would likely reject or mishandle.
      const unmetRequirement =
        (priceRate.cardRequired && "a card on file") ||
        (priceRate.depositRequired && "a deposit") ||
        (priceRate.guaranteeRequired && "a guarantee") ||
        (priceRate.IsPassportMandatory && "passport details") ||
        (priceRate.IsPANMandatory && "PAN details") ||
        null;
      if (unmetRequirement) {
        return { success: false, stage: "pricing-requirements", detail: { reason: "This rate requires " + unmetRequirement + ", which we don't currently collect.", priceRate: priceRate } };
      }
      // The pricing response's own roomId is the authoritative one to book
      // with, per ZentrumHub's guidance - fall back to the rooms&rates one
      // only if this rate's occupancies don't give us one.
      const priceRoomId = priceRate.occupancies && priceRate.occupancies[0] ? priceRate.occupancies[0].roomId : null;
      if (priceRoomId) {
        bookBody.roomsAllocations[0].roomid = priceRoomId;
      }
    }
    if (priceData.isChangeInPrice) {
      // Not blocking - the customer's already paid via Stripe at the price
      // they saw. Flagged to Jack below so he knows if the supplier's price
      // moved against us.
      priceChangeNote = "Price changed since this room was viewed: was " + priceData.oldTotalRate + ", now " + priceData.totalRate + " " + (priceData.currency || "");
    }
  } else {
    console.warn("bookWithZentrumHub " + session.id + ": no recommendationId, skipping the (otherwise mandatory) pricing check");
  }

  let bookInitRes, bookInitData;
  try {
    bookInitRes = await fetchWithTimeout(base + "/bookinit", { method: "POST", headers: headers, body: JSON.stringify(bookBody) }, 8000);
    bookInitData = await bookInitRes.json().catch(function () { return {}; });
  } catch (err) {
    return { success: false, stage: "bookinit", detail: { message: err && err.message } };
  }
  if (!bookInitRes.ok || bookInitData.bookingStatus === "Failed") {
    return { success: false, stage: "bookinit", detail: bookInitData };
  }

  let bookRes, bookData;
  try {
    bookRes = await fetchWithTimeout(base + "/book", { method: "POST", headers: headers, body: JSON.stringify(bookBody) }, 8000);
    bookData = await bookRes.json().catch(function () { return {}; });
  } catch (err) {
    return { success: false, stage: "book", detail: { message: err && err.message } };
  }
  if (!bookRes.ok || bookData.bookingStatus === "Failed") {
    return { success: false, stage: "book", detail: bookData };
  }

  const bookingId = bookData.bookingId || bookInitData.bookingId || session.id;

  // Per ZentrumHub's own guidance: our side must pull the authoritative
  // status through Get Booking Details rather than wait on a push. Their
  // spec says to poll every 3-5 seconds for up to 3 minutes if the status
  // isn't immediately Confirmed - but this function is a Stripe webhook,
  // and Stripe will retry the whole webhook (risking a second, duplicate
  // booking attempt) if we don't respond within its own short timeout. So
  // this polls briefly (a few seconds) rather than the full 3 minutes: long
  // enough to catch a near-instant confirmation, short enough to stay well
  // inside Stripe's patience. A still-pending status after that isn't
  // treated as success or failure - it's reported to Jack as exactly that,
  // so nothing gets silently lost either way.
  let details = null;
  let bookingStatus = bookData.bookingStatus || null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (BOOKING_CONFIRMED.indexOf(bookingStatus) !== -1 || BOOKING_TERMINAL_FAILED.indexOf(bookingStatus) !== -1) break;
    // Leaves room for the Supabase write, the two emails, and the response
    // itself after this returns - all of which happen after this function,
    // still inside the same 30s budget as the calls above.
    if (Date.now() - startedAt > 18000) break;
    await sleep(4000);
    try {
      const detailsRes = await fetchWithTimeout("https://nexus.prod.zentrumhub.com/api/hotel/getBookingDetails", {
        method: "POST",
        headers: headers,
        body: JSON.stringify({ channelId: channelId, bookingId: bookingId }),
      }, 5000);
      if (detailsRes.ok) {
        details = await detailsRes.json();
        const hotelBooking = details && details.hotelBooking;
        if (hotelBooking && hotelBooking.bookingStatus) bookingStatus = hotelBooking.bookingStatus;
      }
    } catch (err) {
      // Keep the last status/details we had; the book response itself still
      // confirms the attempt went through either way.
    }
  }

  const hotelBooking = details && details.hotelBooking;
  const providerConfirmationNumber = (hotelBooking && hotelBooking.providerConfirmationNumber) || bookData.providerConfirmationNumber || null;
  const hotelConfirmationNumber = (hotelBooking && hotelBooking.hotelConfirmationNumber) || bookData.hotelConfirmationNumber || null;

  if (BOOKING_TERMINAL_FAILED.indexOf(bookingStatus) !== -1) {
    return { success: false, stage: "getBookingDetails", detail: { bookingStatus: bookingStatus, bookingId: bookingId } };
  }

  return {
    success: true, bookingId: bookingId, bookingStatus: bookingStatus,
    providerConfirmationNumber: providerConfirmationNumber, hotelConfirmationNumber: hotelConfirmationNumber,
    priceChangeNote: priceChangeNote, details: details,
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).end();
    return;
  }

  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET) {
    res.status(503).end();
    return;
  }

  const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
  const signature = req.headers["stripe-signature"];
  let event;

  try {
    const rawBody = await buffer(req);
    event = stripe.webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    res.status(400).send("Webhook signature verification failed.");
    return;
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const m = session.metadata || {};
    const amountPaid = ((session.amount_total || 0) / 100) + " " + String(session.currency || "").toUpperCase();
    const customerEmail = session.customer_details ? session.customer_details.email : "";

    let result;
    try {
      result = await bookWithZentrumHub(session, m);
    } catch (err) {
      result = { success: false, stage: "exception", detail: { message: err && err.message } };
    }

    console.log(
      "stripe-webhook " + session.id + ": " +
      (result.success ? "booked " + result.bookingId : "FAILED at " + result.stage + " " + JSON.stringify(result.detail).slice(0, 300)) +
      ", customerEmail=" + (customerEmail || "none") + ", resendConfigured=" + Boolean(process.env.RESEND_API_KEY)
    );

    if (result.success) {
      const stillPending = result.bookingStatus && BOOKING_CONFIRMED.indexOf(result.bookingStatus) === -1;
      await saveBookingRecord(session, m, result, customerEmail, stillPending ? "pending" : "confirmed");
      const emailSent = Boolean(process.env.RESEND_API_KEY) && Boolean(customerEmail);
      if (emailSent) {
        await sendCustomerConfirmationEmail({
          to: customerEmail, hotelName: m.hotelName || "", roomName: m.roomName || "",
          checkIn: m.checkIn || "", checkOut: m.checkOut || "", guestsLabel: m.guestsLabel || "",
          amountPaid: amountPaid, bookingId: result.bookingId,
          hotelConfirmationNumber: result.hotelConfirmationNumber,
        });
      }
      await notifyJack("Booked automatically: " + (m.hotelName || ""), {
        hotel: m.hotelName || "", room: m.roomName || "", destination: m.destination || "",
        checkIn: m.checkIn || "", checkOut: m.checkOut || "", guests: m.guestsLabel || "",
        amountPaid: amountPaid, bookingId: result.bookingId, customerEmail: customerEmail,
        bookingStatus: result.bookingStatus || "unknown",
        providerConfirmationNumber: result.providerConfirmationNumber || "(none given)",
        hotelConfirmationNumber: result.hotelConfirmationNumber || "(none given)",
        note: [
          emailSent
            ? "Booked automatically via ZentrumHub, and the customer has already been emailed their confirmation."
            : "Booked automatically via ZentrumHub. The customer hasn't been emailed yet, since no transactional email service is set up. Please forward this confirmation to them directly for now.",
          stillPending
            ? " ZentrumHub hadn't finished confirming this booking as of our last check (status: " + result.bookingStatus + ") - worth double-checking it's gone through properly via the Back Office or ZentrumHub support before relying on it."
            : "",
          result.priceChangeNote ? " " + result.priceChangeNote : "",
        ].join(""),
      });
    } else {
      await notifyJack("Paid booking needs manual confirmation with the hotel", {
        hotel: m.hotelName || "", room: m.roomName || "", destination: m.destination || "",
        checkIn: m.checkIn || "", checkOut: m.checkOut || "", guests: m.guestsLabel || "",
        amountPaid: amountPaid, stripeSessionId: session.id, customerEmail: customerEmail,
        note: "Payment has been collected, but automatic booking failed at the \"" + result.stage + "\" step: " +
          JSON.stringify(result.detail).slice(0, 400) + ". Please book this with the provider manually.",
      });
    }
  }

  res.status(200).json({ received: true });
};
