// Stripe calls this directly (not the browser) the moment a payment actually
// succeeds, so it's the source of truth - unlike the success page, which a
// customer could close before it loads. Needs the raw request body to verify
// Stripe's signature, hence bodyParser is disabled below.
//
// TODO once ZentrumHub's real Book API reference is confirmed: this is where
// the actual hotel booking call belongs, using metadata.token/rateId and the
// guest details collected at checkout. Until then we just email the paid
// booking through to Jack so he can complete it with the provider by hand.
module.exports.config = { api: { bodyParser: false } };

function buffer(req) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    req.on("data", function (chunk) { chunks.push(chunk); });
    req.on("end", function () { resolve(Buffer.concat(chunks)); });
    req.on("error", reject);
  });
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

    try {
      await fetch("https://formsubmit.co/ajax/info@365travel.co", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          _subject: "PAID BOOKING - please confirm with the hotel",
          hotel: m.hotelName || "",
          room: m.roomName || "",
          destination: m.destination || "",
          checkIn: m.checkIn || "",
          checkOut: m.checkOut || "",
          guests: m.guestsLabel || "",
          amountPaid: ((session.amount_total || 0) / 100) + " " + String(session.currency || "").toUpperCase(),
          stripeSessionId: session.id,
          customerEmail: session.customer_details ? session.customer_details.email : "",
          note: "Payment has been collected via Stripe. The room still needs to be booked with the hotel provider manually until automatic booking is wired up.",
        }),
      });
    } catch (err) {
      // Non-fatal: the payment is already captured either way. Stripe will
      // retry this webhook on a non-2xx response, but a failed notification
      // email shouldn't cause a retry loop, so we don't rethrow here.
    }
  }

  res.status(200).json({ received: true });
};
