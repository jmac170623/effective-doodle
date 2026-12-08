// Lets the frontend know whether real payment collection is wired up yet,
// without exposing any keys. While Stripe isn't configured, hotel-detail.html
// falls back to the existing "Enquire" flow untouched. The moment real keys
// are added to Vercel, this flips to true and checkout goes live with no
// further deploy needed.
const ALLOWED_ORIGINS = ["https://365travel.co", "https://www.365travel.co", "http://localhost:9000"];

module.exports = function handler(req, res) {
  const origin = req.headers.origin;
  res.setHeader("Vary", "Origin");
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  const enabled = Boolean(process.env.STRIPE_SECRET_KEY);
  res.setHeader("Cache-Control", "public, max-age=60");
  res.status(200).json({ enabled: enabled });
};
