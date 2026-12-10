// Fetches rich hotel content (photo gallery, amenities, description, policies)
// for a single hotel, shown on the hotel detail page. Kept separate from
// hotel-search.js so the results list doesn't pay for 20+ photos per hotel
// when the visitor only ever opens one of them.
const ALLOWED_ORIGINS = ["https://365travel.co", "https://www.365travel.co", "http://localhost:9000"];

function cleanFacilityName(name) {
  var parts = String(name || "").split(":");
  return parts[parts.length - 1].trim();
}

// Found by sampling real hotels: providers often list the same amenity twice
// under slightly different wording (e.g. a hotel listing both "Iron" and
// "Iron and board" as separate chips). When 2+ names in a group are present
// for the same hotel, only the first (most descriptive) one is kept.
const FACILITY_SYNONYM_GROUPS = [
  ["Iron and board", "Ironing", "Iron"],
  ["Flat-screen TV", "Cable TV", "TV"],
  ["Shower/Bathtub", "Shower"],
  ["Accessibility features", "Wheelchair Accessible"],
  ["Barbecue grill(s)", "Barbeque"],
  ["Fitness facilities", "Gym"],
  ["Free Wi-Fi", "Wi-Fi", "Internet access"],
  ["Free parking", "Free Parking on Premises"],
];

// A vague facility name that adds nothing once a more specific version of the
// same thing is also listed (e.g. both bare "Parking" and "Parking nearby").
// The vague one is dropped only when a specific one is actually present -
// never invented when it's the only parking/pool info a hotel has.
const FACILITY_GENERIC_IF_SPECIFIC_PRESENT = {
  "Parking": ["Free parking", "Free Parking on Premises", "Parking nearby"],
  "Swimming pool": ["Outdoor pool", "Indoor Pool", "Heated swimming pool", "Seasonal outdoor swimming pool"],
};

function dedupeFacilityNames(names) {
  var present = {};
  names.forEach(function (n) { present[n] = true; });
  var dropped = {};

  FACILITY_SYNONYM_GROUPS.forEach(function (group) {
    var matches = group.filter(function (n) { return present[n]; });
    matches.slice(1).forEach(function (n) { dropped[n] = true; });
  });

  Object.keys(FACILITY_GENERIC_IF_SPECIFIC_PRESENT).forEach(function (generic) {
    if (!present[generic]) return;
    var hasSpecific = FACILITY_GENERIC_IF_SPECIFIC_PRESENT[generic].some(function (s) {
      return present[s] && !dropped[s];
    });
    if (hasSpecific) dropped[generic] = true;
  });

  return names.filter(function (n) { return !dropped[n]; });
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

// The provider gives each facility a numeric groupId with no name attached.
// This mapping was built by sampling facilities across dozens of real hotels
// and clustering by which names actually share a groupId (e.g. groupId 16 is
// consistently Wi-Fi/internet-related, groupId 13 is consistently pool-
// related), not guessed from the facility name alone. Unmapped groupIds (the
// provider's set isn't fully enumerable) fall back to "General" so nothing
// is ever dropped.
const FACILITY_GROUP_CATEGORY = {
  "0": "General", "1": "Parking & Transport", "3": "Family & Accessibility",
  "4": "Activities & Entertainment", "5": "Food & Drink", "6": "Internet & Business",
  "7": "Services", "8": "Food & Drink", "9": "Pool, Spa & Wellness", "10": "General",
  "11": "General", "12": "Services", "13": "Pool, Spa & Wellness", "14": "Food & Drink",
  "15": "General", "16": "Internet & Business", "17": "Pool, Spa & Wellness",
  "18": "Parking & Transport", "21": "Activities & Entertainment", "24": "Services",
  "28": "Activities & Entertainment", "30": "Health & Safety", "31": "Pool, Spa & Wellness",
  "32": "Services", "34": "Family & Accessibility", "36": "Activities & Entertainment",
  "38": "General", "41": "Activities & Entertainment", "43": "Activities & Entertainment",
  "44": "Food & Drink", "48": "Services", "49": "Services", "50": "Activities & Entertainment",
  "54": "Activities & Entertainment", "56": "Activities & Entertainment", "59": "General",
  "62": "General", "63": "Services", "67": "Activities & Entertainment",
  "69": "Activities & Entertainment", "74": "Parking & Transport",
  "76": "Activities & Entertainment", "78": "Food & Drink", "80": "Services",
};
const CATEGORY_ORDER = [
  "General", "Internet & Business", "Food & Drink", "Pool, Spa & Wellness",
  "Parking & Transport", "Services", "Family & Accessibility",
  "Activities & Entertainment", "Health & Safety", "Languages Spoken",
];
const LANGUAGE_NAMES = [
  "English", "French", "Spanish", "Italian", "Portuguese", "Polish", "German",
  "Russian", "Arabic", "Chinese", "Japanese", "Korean", "Dutch", "Multi-language staff",
];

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
      res.status(200).json({
        hotelId: hotelId,
        raw: (hotel.facilities || []).map(function (f) { return { name: f.name, cleaned: cleanFacilityName(f.name), groupId: f.groupId }; }),
      });
      return;
    }

    const seenFacilities = {};
    const allNames = [];
    const nameCategory = {};
    (hotel.facilities || []).forEach(function (f) {
      var name = cleanFacilityName(f.name);
      if (!name || seenFacilities[name]) return;
      seenFacilities[name] = true;
      allNames.push(name);
      nameCategory[name] = LANGUAGE_NAMES.indexOf(name) !== -1
        ? "Languages Spoken"
        : (FACILITY_GROUP_CATEGORY[String(f.groupId)] || "General");
    });

    const categoryOrder = [];
    const categoryItems = {};
    dedupeFacilityNames(allNames).forEach(function (name) {
      var category = nameCategory[name];
      if (!categoryItems[category]) { categoryItems[category] = []; categoryOrder.push(category); }
      categoryItems[category].push(name);
    });
    const facilities = CATEGORY_ORDER
      .filter(function (c) { return categoryItems[c]; })
      .concat(categoryOrder.filter(function (c) { return CATEGORY_ORDER.indexOf(c) === -1; }))
      .map(function (category) { return { category: category, items: categoryItems[category] }; });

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
