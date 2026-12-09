// Fetches rich hotel content (photo gallery, amenities, description, policies)
// for a single hotel, shown on the hotel detail page. Kept separate from
// hotel-search.js so the results list doesn't pay for 20+ photos per hotel
// when the visitor only ever opens one of them.
const ALLOWED_ORIGINS = ["https://365travel.co", "https://www.365travel.co", "http://localhost:9000"];

function cleanFacilityName(name) {
  var parts = String(name || "").split(":");
  return parts[parts.length - 1].trim();
}

// Lower number = shown earlier in the gallery. The photos most likely to
// influence a booking decision (exterior, lobby, pool/spa, dining) come
// first; everyday utility shots (bathroom, kitchen) come last.
const CAPTION_PRIORITY = {
  exterior: 1, lobby: 2, sports: 3, spa: 4, beach: 5, pool: 5,
  restaurant: 6, entertainment: 7, business: 8, balcony: 9,
  guest_rooms: 10, hotel_rooms: 11, outside: 12, bathroom: 13,
  kitchen: 14, meal: 15, people: 16,
};
const CAPTION_LABELS = {
  exterior: "Exterior", lobby: "Lobby", sports: "Sports & Leisure", spa: "Spa",
  beach: "Beach", pool: "Pool", restaurant: "Restaurant", entertainment: "Entertainment",
  business: "Business Center", balcony: "Balcony", guest_rooms: "Guest Room",
  hotel_rooms: "Guest Room", outside: "Outdoor", bathroom: "Bathroom",
  kitchen: "Kitchen", meal: "Dining", people: "On-site",
};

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

  if (!hotelId) {
    res.status(400).json({ error: "Missing hotelId." });
    return;
  }

  const apiKey = process.env.ZENTRUMHUB_API_KEY;
  const accountId = process.env.ZENTRUMHUB_ACCOUNT_ID;
  const channelId = process.env.ZENTRUMHUB_CHANNEL_ID;
  const customerIp = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "127.0.0.1";

  try {
    const upstream = await fetch("https://nexus.prod.zentrumhub.com/api/content/hotelcontent/getHotelContent", {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        accountId,
        apiKey,
        "customer-ip": customerIp,
        correlationId: `content-${Date.now()}`,
      },
      body: JSON.stringify({
        hotelIds: [hotelId],
        channelId,
        culture: "en-US",
        contentFields: ["Basic", "Images", "Facilities", "Descriptions", "Policies"],
      }),
    });

    if (!upstream.ok) {
      res.status(502).json({ error: "Couldn't load hotel details." });
      return;
    }

    const data = await upstream.json();
    const hotel = (data.hotels || [])[0];
    if (!hotel) {
      res.status(200).json({ images: [], facilities: [], descriptions: [], policies: [] });
      return;
    }

    const images = (hotel.images || [])
      .map(function (img, i) {
        var links = img.links || [];
        var xl = links.find(function (l) { return l.size === "Xl"; });
        var xxl = links.find(function (l) { return l.size === "Xxl"; });
        var standard = links.find(function (l) { return l.size === "Standard"; });
        var thumb = xl || standard || links[0];
        var full = xxl || xl || links[0];
        if (!thumb || !full) return null;
        var caption = img.caption || "";
        return {
          thumb: thumb.url,
          full: full.url,
          label: CAPTION_LABELS[caption] || "",
          category: caption.toLowerCase(),
          sortKey: (CAPTION_PRIORITY[caption] || 20) * 1000 + i,
        };
      })
      .filter(Boolean)
      .sort(function (a, b) { return a.sortKey - b.sortKey; })
      .slice(0, 24)
      .map(function (img) { return { thumb: img.thumb, full: img.full, label: img.label, category: img.category }; });

    if (q.debugFacilities) {
      res.status(200).json({ rawFacilities: (hotel.facilities || []).slice(0, 80) });
      return;
    }

    const seenFacilities = {};
    const facilities = (hotel.facilities || [])
      .map(function (f) { return cleanFacilityName(f.name); })
      .filter(function (name) {
        if (!name || seenFacilities[name]) return false;
        seenFacilities[name] = true;
        return true;
      });

    const descriptions = (hotel.descriptions || [])
      .filter(function (d) { return d.text && d.text.trim(); })
      .map(function (d) {
        const text = d.text.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
        return { type: d.type, text: text };
      });

    const rawPolicies = (hotel.policies || [])
      .filter(function (p) { return p.text && p.text.trim() && p.text.trim() !== "unspecified"; })
      .map(function (p) {
        const text = p.text
          .replace(/\r\n/g, " ")
          .replace(/<\/(li|p)>/gi, "\n")
          .replace(/<[^>]+>/g, "")
          .replace(/[ \t]+/g, " ")
          .split("\n")
          .map(function (line) { return line.trim(); })
          .filter(Boolean)
          .join("\n");
        return { type: p.type, text: text };
      })
      .sort(function (a, b) { return b.text.length - a.text.length; });

    const kept = [];
    rawPolicies.forEach(function (p) {
      var alreadyCovered = kept.some(function (k) { return k.text.indexOf(p.text) !== -1; });
      if (!alreadyCovered) kept.push(p);
    });

    // Merge entries that share a type (e.g. two separate "Meals" notes) into
    // one block instead of showing duplicate headings.
    const groupOrder = [];
    const groupText = {};
    kept.forEach(function (p) {
      if (!groupText[p.type]) { groupText[p.type] = []; groupOrder.push(p.type); }
      groupText[p.type].push(p.text);
    });
    const groupedPolicies = groupOrder.map(function (type) {
      return { type: type, text: groupText[type].join("\n") };
    });

    // The provider splits some requirements into several raw config fields
    // (Deposit-Price, Deposit-PriceUnit, Shuttle-Inclusion, Cot-PriceUnit...)
    // instead of one sentence. Shown as-is these read like leaked internal
    // field names/values, so collapse the deposit family into a human
    // sentence, and drop any other raw hyphenated-key field we don't have a
    // combiner for rather than show the raw key/value.
    function looksLikeRawField(type, text) {
      if (!/^[a-z]+-[a-z]+$/i.test(type)) return false;
      if (/[.!?]\s*$/.test(text) && text.length > 20) return false;
      return true;
    }
    const depositFields = {};
    const policies = [];
    groupedPolicies.forEach(function (p) {
      var match = /^deposit-(.+)$/i.exec(p.type);
      if (match) {
        depositFields[match[1].toLowerCase()] = p.text;
      } else if (looksLikeRawField(p.type, p.text)) {
        return;
      } else {
        policies.push(p);
      }
    });
    if (depositFields.price) {
      var unit = (depositFields.priceunit || "").replace(/_/g, " ");
      policies.push({ type: "Deposit", text: "A deposit of " + depositFields.price + (unit ? " (" + unit + ")" : "") + " is required." });
    }

    res.setHeader("Cache-Control", "public, max-age=3600");
    res.status(200).json({ images: images, facilities: facilities, descriptions: descriptions, policies: policies });
  } catch (err) {
    res.status(502).json({ error: "Couldn't load hotel details." });
  }
};
