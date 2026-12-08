// Lets the confirmation page show what was actually booked/paid, without
// ever exposing the Stripe secret key to the browser. Only returns the
// handful of fields the page needs, nothing else from the session.
const ALLOWED_ORIGINS = ["https://365travel.co", "https://www.365travel.co", "http://localhost:9000"];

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

  if (!process.env.STRIPE_SECRET_KEY) {
    res.status(503).json({ error: "Payments aren't set up yet." });
    return;
  }

  const sessionId = req.query && req.query.session_id ? String(req.query.session_id) : "";
  if (!sessionId) {
    res.status(400).json({ error: "Missing session_id." });
    return;
  }

  try {
    const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const m = session.metadata || {};

    res.status(200).json({
      paid: session.payment_status === "paid",
      hotelName: m.hotelName || "",
      roomName: m.roomName || "",
      destination: m.destination || "",
      checkIn: m.checkIn || "",
      checkOut: m.checkOut || "",
      guestsLabel: m.guestsLabel || "",
      amountTotal: session.amount_total,
      currency: session.currency,
      customerEmail: session.customer_details ? session.customer_details.email : "",
    });
  } catch (err) {
    res.status(404).json({ error: "Couldn't find that booking." });
  }
};
