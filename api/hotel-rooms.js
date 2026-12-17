// Fetches real room-level rates for one hotel from a prior /api/hotel-search,
// using the search token that Availability call returned. The API key stays
// server-side, as always.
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

  const q = req.query || {};
  const hotelId = q.hotelId ? String(q.hotelId) : "";
  const token = q.token ? String(q.token) : "";

  if (!hotelId || !token) {
    res.status(400).json({ error: "Missing hotelId or token. Please search again." });
    return;
  }

  const apiKey = process.env.ZENTRUMHUB_API_KEY;
  const accountId = process.env.ZENTRUMHUB_ACCOUNT_ID;
  const customerIp = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "127.0.0.1";
  // Reuse the correlationId the search call minted, carried here from the
  // frontend, so it stays the same guid through to booking. Only mints a
  // fresh one for an old link that predates this, rather than breaking it.
  const correlationId = (q.correlationId && String(q.correlationId)) || `rooms-${Date.now()}`;

  try {
    const upstream = await fetch(
      "https://nexus.prod.zentrumhub.com/api/hotel/" + encodeURIComponent(hotelId) + "/roomsandrates/" + encodeURIComponent(token),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          accountId,
          apiKey,
          "customer-ip": customerIp,
          correlationId: correlationId,
        },
        body: JSON.stringify({ searchSpecificProviders: false }),
      }
    );

    if (!upstream.ok) {
      const upstreamText = await upstream.text().catch(function () { return ""; });
      const debugInfo = q.debug ? { debugStatus: upstream.status, debugBody: upstreamText.slice(0, 500) } : {};
      if (upstream.status === 404 || upstream.status === 410) {
        res.status(502).json(Object.assign({ error: "This search has expired. Please go back and search again." }, debugInfo));
      } else if (upstream.status === 429) {
        res.status(502).json(Object.assign({ error: "We're getting a lot of requests right now. Please try again in a moment." }, debugInfo));
      } else {
        res.status(502).json(Object.assign({ error: "We're having trouble reaching the hotel provider right now. Please try again shortly." }, debugInfo));
      }
      return;
    }

    const data = await upstream.json();
    const hotel = data.hotel || {};

    // The Book flow's mandatory price-check step needs a recommendationId,
    // not the rateId itself - ZentrumHub groups rates into "recommendations"
    // at the top level, each listing which rateIds it covers.
    const recommendationByRateId = {};
    (hotel.recommendations || []).forEach(function (rec) {
      (rec.rates || []).forEach(function (rateId) { recommendationByRateId[rateId] = rec.id; });
    });

    const roomsById = {};
    (hotel.rooms || []).forEach(function (r) {
      roomsById[r.id] = {
        roomId: r.id,
        name: r.name,
        beds: (r.beds || []).map(function (b) { return b.count + "x " + b.type; }).join(", "),
        facilities: (r.facilities || []).map(function (f) { return f.name; }),
        rates: [],
      };
    });

    (hotel.rates || []).forEach(function (rate) {
      const roomId = rate.occupancies && rate.occupancies[0] ? rate.occupancies[0].roomId : null;
      const room = roomId && roomsById[roomId];
      if (!room) return;

      // The provider gives a schedule of cancellation-fee windows rather than
      // a single deadline. The free-cancellation date is the end of whichever
      // window still charges nothing.
      var freeCancellationUntil = null;
      var cancelRules = (rate.cancellationPolicies && rate.cancellationPolicies[0] && rate.cancellationPolicies[0].rules) || [];
      var freeRule = cancelRules.find(function (rule) { return (rule.value || 0) === 0; });
      if (freeRule) freeCancellationUntil = freeRule.end;

      room.rates.push({
        rateId: rate.id,
        recommendationId: recommendationByRateId[rate.id] || null,
        totalRate: rate.totalRate,
        baseRate: rate.baseRate,
        refundable: Boolean(rate.refundable),
        payAtHotel: Boolean(rate.payAtHotel),
        cardRequired: Boolean(rate.cardRequired),
        allGuestsInfoRequired: Boolean(rate.allGuestsInfoRequired),
        boardBasis: rate.boardBasis ? rate.boardBasis.type : null,
        freeCancellationUntil: freeCancellationUntil,
      });
    });

    const rooms = Object.values(roomsById)
      .filter(function (r) { return r.rates.length > 0; })
      .map(function (r) {
        r.rates.sort(function (a, b) { return a.totalRate - b.totalRate; });
        return r;
      })
      .sort(function (a, b) { return a.rates[0].totalRate - b.rates[0].totalRate; });

    res.setHeader("Cache-Control", "public, max-age=60");
    res.status(200).json({ currency: data.currency || "USD", rooms });
  } catch (err) {
    res.status(502).json({ error: "Couldn't load room rates. Please try again." });
  }
};
