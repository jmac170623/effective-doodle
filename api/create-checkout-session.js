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

// The price is never taken from the browser. The server looks the rate up
// again with the supplier (prices come back in USD) and converts it with the
// same table the site displays prices with. Keep this in step with
// CURRENCY_RATES in hotel-detail.html and search-results.html. Amounts are
// whole units, exactly as the site shows them.
const CURRENCY_RATES = { USD: 1, GBP: 0.79, EUR: 0.92, AUD: 1.52 };

async function fetchSupplierRate(hotelId, token, rateId, correlationId) {
  const upstream = await fetch(
    "https://nexus.prod.zentrumhub.com/api/hotel/" + encodeURIComponent(hotelId) + "/roomsandrates/" + encodeURIComponent(token),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        accountId: process.env.ZENTRUMHUB_ACCOUNT_ID,
        apiKey: process.env.ZENTRUMHUB_API_KEY,
        "customer-ip": "127.0.0.1",
        correlationId: correlationId || ("checkout-" + Date.now()),
      },
      body: JSON.stringify({ searchSpecificProviders: false }),
    }
  );
  if (upstream.status === 404 || upstream.status === 410) return { expired: true };
  if (!upstream.ok) return { error: true };
  const data = await upstream.json();
  const hotel = data.hotel || {};
  const rate = (hotel.rates || []).find(function (r) { return String(r.id) === String(rateId); });
  if (!rate) return { missing: true };
  let recommendationId = null;
  (hotel.recommendations || []).forEach(function (rec) {
    if ((rec.rates || []).map(String).indexOf(String(rateId)) !== -1) recommendationId = rec.id;
  });
  return {
    currency: data.currency || "USD",
    totalRate: Number(rate.totalRate),
    roomId: rate.occupancies && rate.occupancies[0] ? rate.occupancies[0].roomId : null,
    recommendationId: recommendationId,
  };
}
function cleanName(s) {
  return String(s == null ? "" : s).replace(/[\u0000-\u001f|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

// Where Stripe's "back" link returns to: the same hotel page, with the
// guest mix, star rating and results filters it was opened with, so paying
// again after going back books the same guests.
function cancelParams(body) {
  const params = new URLSearchParams({
    hotelId: body.hotelId, token: body.token, name: body.hotelName,
    destination: body.destination, checkIn: body.checkIn, checkOut: body.checkOut, guestsLabel: body.guestsLabel || ""
  });
  ["occupancies", "view", "stars"].forEach(function (key) {
    const value = body[key] == null ? "" : String(body[key]).slice(0, 500);
    if (value) params.set(key, value);
  });
  return params;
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

  const currencyCode = String(body.currency).toUpperCase();
  if (!CURRENCY_RATES[currencyCode]) {
    res.status(400).json({ error: "Unsupported currency." });
    return;
  }
  const currency = currencyCode.toLowerCase();
  // Carried from search through rooms&rates; falls back to a fresh one only
  // for an old link minted before this existed.
  const correlationId = (body.correlationId && String(body.correlationId)) || ("checkout-" + Date.now());

  let supplier;
  try {
    supplier = await fetchSupplierRate(body.hotelId, body.token, body.rateId, correlationId);
  } catch (err) {
    supplier = { error: true };
  }
  if (supplier.expired) {
    res.status(409).json({ code: "search_expired", error: "Prices for this search have expired. Search again to see current rooms and rates." });
    return;
  }
  if (supplier.missing || (supplier.roomId && String(supplier.roomId) !== String(body.roomId))) {
    res.status(409).json({ code: "rate_unavailable", error: "This rate is no longer available. Please choose another room." });
    return;
  }
  if (supplier.error || supplier.currency !== "USD" || !(supplier.totalRate > 0)) {
    res.status(502).json({ error: "Couldn't confirm the price with the hotel. Please try again." });
    return;
  }

  const amountMajor = Math.round(supplier.totalRate * CURRENCY_RATES[currencyCode]);
  if (amountMajor !== Math.round(Number(body.totalRate))) {
    res.status(409).json({ code: "price_changed", error: "The price for this room has just changed. Refresh the page to see the latest price.", newTotal: amountMajor, currency: currencyCode });
    return;
  }
  const amount = amountMajor * 100;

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
      cancel_url: origin2 + "/hotel-detail.html?" + cancelParams(body).toString(),
      metadata: {
        hotelId: String(body.hotelId),
        hotelName: body.hotelName,
        roomName: body.roomName,
        roomId: String(body.roomId),
        rateId: String(body.rateId),
        recommendationId: supplier.recommendationId ? String(supplier.recommendationId) : (body.recommendationId ? String(body.recommendationId) : ""),
        token: String(body.token),
        correlationId: correlationId,
        destination: body.destination,
        checkIn: body.checkIn,
        checkOut: body.checkOut,
        guestsLabel: body.guestsLabel || "",
        baseCurrency: "USD",
        baseRate: String(supplier.totalRate),
        numOfAdults: String(body.numOfAdults || 1),
        childAges: JSON.stringify(body.childAges || []),
        userId: body.userId ? String(body.userId).slice(0, 100) : "",
        ...guestMetadata(body),
      },
    });

    res.status(200).json({ url: session.url });
  } catch (err) {
    res.status(502).json({ error: "Couldn't start checkout. Please try again." });
  }
};
