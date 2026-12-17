// Creates a Stripe Checkout Session for a single room/rate selection. Stripe
// hosts the actual card entry page, so raw card numbers never touch our
// server - this endpoint only ever sees the amount and booking details.
//
// Until Jack's Stripe account exists and its keys are added to Vercel's
// environment variables, this responds 503 and the frontend falls back to
// the existing "Enquire" flow (see api/payments-status.js).
//
// Collects the paying customer's billing name/phone/address through Stripe
// itself (billing_address_collection + phone_number_collection below) so the
// webhook has everything it needs for the Book API's billingContact and lead
// guest, without a separate form of our own. api/stripe-webhook.js is where
// the actual ZentrumHub Book call happens once payment succeeds.
const ALLOWED_ORIGINS = ["https://365travel.co", "https://www.365travel.co", "http://localhost:9000"];

// Guest names travel to the webhook through Stripe metadata, which caps each
// value at 500 characters, so every guest gets a short key of their own
// ("guest_1": "Adult|Sam|Jones") instead of one long JSON list.
const MAX_GUESTS = 20;
function cleanName(s) {
  return String(s == null ? "" : s).replace(/[\u0000-\u001f|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

function guestMetadata(body) {
  const out = {};
  const lead = body.leadGuest || {};
  const leadFirst = cleanName(lead.firstname);
  const leadLast = cleanName(lead.lastname);
  if (leadFirst && leadLast) out.leadGuest = leadFirst + "|" + leadLast;
  const extras = Array.isArray(body.extraGuests) ? body.extraGuests.slice(0, MAX_GUESTS) : [];
  extras.forEach(function (g, i) {
    const first = cleanName(g && g.firstname);
    const last = cleanName(g && g.lastname);
    if (!first || !last) return;
    const type = g.type === "Child" ? "Child" : "Adult";
    const age = type === "Child" ? String(parseInt(g.age, 10) || 0) : "";
    out["guest_" + (i + 1)] = [type, first, last, age].join("|");
  });
  return out;
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin;
  res.setHeader("Vary", "Origin");
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed." });
    return;
  }

  if (!process.env.STRIPE_SECRET_KEY) {
    res.status(503).json({ error: "Payments aren't set up yet." });
    return;
  }

  const body = req.body || {};
  const required = ["hotelId", "hotelName", "roomName", "roomId", "rateId", "token", "totalRate", "currency", "checkIn", "checkOut", "destination"];
  const missing = required.filter(function (key) { return !body[key] && body[key] !== 0; });
  if (missing.length) {
    res.status(400).json({ error: "Missing required field(s): " + missing.join(", ") });
    return;
  }

  const currency = String(body.currency).toLowerCase();
  const amount = Math.round(Number(body.totalRate) * 100);
  if (!amount || amount <= 0) {
    res.status(400).json({ error: "Invalid amount." });
    return;
  }

  try {
    const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
    const origin2 = ALLOWED_ORIGINS.includes(origin) ? origin : "https://365travel.co";

    const backParams = new URLSearchParams({
      destination: body.destination, checkIn: body.checkIn, checkOut: body.checkOut, guestsLabel: body.guestsLabel || ""
    });

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      billing_address_collection: "required",
      phone_number_collection: { enabled: true },
      line_items: [{
        price_data: {
          currency: currency,
          unit_amount: amount,
          product_data: {
            name: body.hotelName + " · " + body.roomName,
            description: body.destination + " · " + body.checkIn + " to " + body.checkOut,
          },
        },
        quantity: 1,
      }],
      success_url: origin2 + "/booking-confirmation.html?session_id={CHECKOUT_SESSION_ID}",
      cancel_url: origin2 + "/hotel-detail.html?" + new URLSearchParams({
        hotelId: body.hotelId, token: body.token, name: body.hotelName,
        destination: body.destination, checkIn: body.checkIn, checkOut: body.checkOut, guestsLabel: body.guestsLabel || ""
      }).toString(),
      metadata: {
        hotelId: String(body.hotelId),
        hotelName: body.hotelName,
        roomName: body.roomName,
        roomId: String(body.roomId),
        rateId: String(body.rateId),
        recommendationId: body.recommendationId ? String(body.recommendationId) : "",
        token: String(body.token),
        destination: body.destination,
        checkIn: body.checkIn,
        checkOut: body.checkOut,
        guestsLabel: body.guestsLabel || "",
        baseCurrency: body.baseCurrency || "USD",
        baseRate: body.baseRate != null ? String(body.baseRate) : "",
        numOfAdults: String(body.numOfAdults || 1),
        childAges: JSON.stringify(body.childAges || []),
        ...guestMetadata(body),
      },
    });

    res.status(200).json({ url: session.url });
  } catch (err) {
    res.status(502).json({ error: "Couldn't start checkout. Please try again." });
  }
};
