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
// Known gap, flagged rather than faked: there's no transactional email
// service wired in yet to send the CUSTOMER their own confirmation.
// formsubmit.co (used below for Jack's notifications) only forwards to one
// pre-verified inbox, not arbitrary customer addresses - a real provider
// (e.g. Resend) needs setting up for that piece.
module.exports.config = { api: { bodyParser: false } };

function buffer(req) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    req.on("data", function (chunk) { chunks.push(chunk); });
    req.on("end", function () { resolve(Buffer.concat(chunks)); });
    req.on("error", reject);
  });
}

async function notifyJack(subject, fields) {
  try {
    await fetch("https://formsubmit.co/ajax/info@365travel.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(Object.assign({ _subject: subject }, fields)),
    });
  } catch (err) {
    // Non-fatal: the payment (and, where it succeeded, the booking) already
    // happened either way. A failed notification shouldn't cause Stripe to
    // retry this webhook.
  }
}

function splitName(fullName) {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  const first = parts.shift() || "Guest";
  const last = parts.join(" ") || "Guest";
  return { first: first, last: last };
}

async function bookWithZentrumHub(session, m) {
  const apiKey = process.env.ZENTRUMHUB_API_KEY;
  const accountId = process.env.ZENTRUMHUB_ACCOUNT_ID;
  const channelId = process.env.ZENTRUMHUB_CHANNEL_ID;
  const correlationId = "book-" + session.id;
  const customer = session.customer_details || {};
  const address = customer.address || {};
  const leadName = splitName(customer.name);

  const numOfAdults = Math.max(1, parseInt(m.numOfAdults, 10) || 1);
  let childAges = [];
  try { childAges = JSON.parse(m.childAges || "[]"); } catch (err) { childAges = []; }
  let extraGuests = [];
  try { extraGuests = JSON.parse(m.extraGuests || "[]"); } catch (err) { extraGuests = []; }

  // Guest 1 is always the paying customer (their details came from Stripe's
  // own billing fields). Guests beyond that come from the guest-details step
  // on hotel-detail.html when the rate required individual names; otherwise
  // they default to the lead guest's name, which suppliers that don't need
  // per-guest identification accept.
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
    title: "Mr", firstName: leadName.first, lastName: leadName.last, age: 30,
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

  // Price check first, where we have a recommendationId - best effort only.
  // We've seen bookinit succeed without it in testing, so a failure here
  // shouldn't block the booking attempt itself.
  if (m.recommendationId) {
    try {
      await fetch(base + "/price/recommendation/" + encodeURIComponent(m.recommendationId), { method: "GET", headers: headers });
    } catch (err) {
      // Non-fatal, see comment above.
    }
  }

  const bookInitRes = await fetch(base + "/bookinit", { method: "POST", headers: headers, body: JSON.stringify(bookBody) });
  const bookInitData = await bookInitRes.json().catch(function () { return {}; });
  if (!bookInitRes.ok || bookInitData.bookingStatus === "Failed") {
    return { success: false, stage: "bookinit", detail: bookInitData };
  }

  const bookRes = await fetch(base + "/book", { method: "POST", headers: headers, body: JSON.stringify(bookBody) });
  const bookData = await bookRes.json().catch(function () { return {}; });
  if (!bookRes.ok || bookData.bookingStatus === "Failed") {
    return { success: false, stage: "book", detail: bookData };
  }

  const bookingId = bookData.bookingId || bookInitData.bookingId || session.id;

  // Per ZentrumHub's own guidance: our side must pull the authoritative
  // status through Get Booking Details rather than wait on a push.
  let details = null;
  try {
    const detailsRes = await fetch("https://nexus.prod.zentrumhub.com/api/hotel/getBookingDetails", {
      method: "POST",
      headers: headers,
      body: JSON.stringify({ channelId: channelId, bookingId: bookingId }),
    });
    if (detailsRes.ok) details = await detailsRes.json();
  } catch (err) {
    // Non-fatal: we still have the book response itself to confirm success.
  }

  return { success: true, bookingId: bookingId, details: details };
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

    if (result.success) {
      // TODO: send the customer their own confirmation once a transactional
      // email provider is wired in (see the file-level comment above) -
      // until then Jack needs to forward this on himself.
      await notifyJack("Booked automatically - " + (m.hotelName || ""), {
        hotel: m.hotelName || "", room: m.roomName || "", destination: m.destination || "",
        checkIn: m.checkIn || "", checkOut: m.checkOut || "", guests: m.guestsLabel || "",
        amountPaid: amountPaid, bookingId: result.bookingId, customerEmail: customerEmail,
        note: "Booked automatically via ZentrumHub. The customer hasn't been emailed yet - that piece needs a transactional email service that isn't set up - so please forward this confirmation to them directly for now.",
      });
    } else {
      await notifyJack("PAID BOOKING - please confirm with the hotel", {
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
