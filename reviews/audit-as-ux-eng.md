# UX audit and design critique: booking flow

**Perspective**: UX engineer, plus a visual design critique
**Date**: 12 Dec 2026
**Scope**: The working branch as built: search → results → hotel page → review dialog → Stripe → confirmation
**Method**: Read the page code and the `api/` handlers. Ran the flow against the live API (London, 11–14 Jan 2027, 2 adults) at 1440px and 390px. The Stripe call was stubbed, so no checkout session was created.

## Summary
The flow is short and honest. There is one search, one results list, one hotel page and one review step before Stripe. The review dialog is the best part: it shows the hotel, room, dates, guests, cancellation terms and total, and says nothing is charged yet. The problems are below.
- Three of them are flow bugs that can lead to a wrong booking or a stuck customer: multi-room searches, the phone name error, and returning from Stripe.
- Several are wayfinding problems: long waits with no words on screen, and the rooms sitting far down the hotel page.

## User journey map
| # | Step | What the user sees | Status |
|---|---|---|---|
| 1 | Search on the homepage | Four fields, then Search | OK |
| 2 | Wait for results | Grey skeletons and a "Searching…" heading. The first live search took **~19s**, with no other text | WARN |
| 3 | Scan results | Photo, type, name, breakfast/cancellation tags, total and per-night price | OK |
| 4 | Filter or sort | Sidebar with counts and a price histogram. On phones it's a sheet with "Show N stays" | OK |
| 5 | Load more | Infinite scroll. If loading fails, nothing is shown | WARN |
| 6 | Open a hotel ("View rooms") | Lands on the gallery and description. **Rooms start ~2,000px down** (desktop) and ~1,760px (phone) | WARN |
| 7 | Compare rooms | Grouped by room type, each rate with tags, total and per-night price | OK |
| 8 | Change dates or guests | Not possible here. You have to go back to results or the homepage | WARN |
| 9 | Pay & Book → review dialog | A clear summary and guest names where needed | OK |
| 10 | Continue with names missing (phone) | The error appears **below the fold**, so the tap seems to do nothing | FAIL |
| 11 | Stripe checkout | The lead guest's name comes from the card's billing name | WARN |
| 12 | Back from Stripe without paying | Returns to the hotel page **without the guest mix**, which resets to 2 adults | FAIL |
| 13 | Confirmation | "Payment received", a reference and the details. It doesn't say what happens if the hotel can't confirm | WARN |
| — | Searches with 2+ rooms | The picker allows up to 6 rooms, but only room 1 is priced and booked | FAIL |

## Verdict: APPROVE WITH CHANGES
The happy path for one room works and reads well. Fix the critical issues before more traffic goes to paid bookings.

## Critical issues (must fix)
| # | Issue | Step | Impact on the user | Fix |
|---|---|---|---|---|
| C1 | **Resolved (17 Dec):** online booking is limited to one room, with a "Need more than one room? Ask our team" link; older multi-room links fall back to "Book with our team". *Original finding:* **Multi-room bookings book one room.** The guests picker allows up to 6 rooms. `hotel-detail.html` only reads `occupancies[0]`, `api/hotel-rooms.js` maps each rate to `occupancies[0].roomId`, and `api/stripe-webhook.js` sends a single `roomsAllocations` entry. | 1, 9, 11 | Someone booking 2 rooms for a family may pay and get one room, or a price for one room. This is the worst kind of travel failure: found out at check-in. | Short term: limit the picker to 1 room and add a line, "Booking more than one room? Our team can help." Long term: support multi-room rates end to end. *First check with ZentrumHub what a multi-occupancy rate covers.* |
| C2 | **Resolved (17 Dec):** the review step now asks for one full-name box per guest (contact details only for the main guest, on Stripe); errors show under the empty box, which is scrolled into view and focused. *Original finding:* **On phones, the missing-name error is off-screen.** The error sits under the Stripe note, below the fields. On 390px the dialog is taller than the screen, so tapping "Continue" seems to do nothing. The empty fields aren't marked either. | 10 | People tap repeatedly, then give up or think checkout is broken. | On submit, focus and scroll to the first empty field. Set `aria-invalid` on it, show the message under that field, and keep the summary error as well. |
| C3 | **Resolved (17 Dec):** Stripe's back link now carries `occupancies`, `view` and `stars`. *Original finding:* **Returning from Stripe loses the guests.** `cancel_url` in `api/create-checkout-session.js` leaves out `occupancies`, `view` and `stars`. The hotel page then assumes 2 adults and no children. | 12 | A family of 2 adults and 1 child who goes back and pays again is booked as 2 adults, and the child's name and age never reach the hotel. The star rating and filters also disappear. | Add `occupancies`, `view` and `stars` to `cancel_url`, the same way `backHref` already does. |
| C4 | **Partly resolved (17 Dec):** the server now re-prices the rate with the supplier and computes the amount itself, refusing the checkout if the price changed. Exchange rates are still the fixed table, now held on the server too. *Original finding:* **The browser sets the amount and currency charged.** The amount uses fixed exchange rates (GBP 0.79, EUR 0.92, AUD 1.52), and the server charges whatever `totalRate` it receives. *This is outside the UX lens, but too serious to leave out.* | 9, 11 | The customer pays what they saw, which is fine for them. But the price can drift from the supplier's real USD cost, and anyone can send a lower amount to the API. | Have the server re-price from `rateId`/`recommendationId` and convert using live rates. This is the open "exchange rates need a backend change" item. |

## Recommendations
| # | Issue | Impact | Fix |
|---|---|---|---|
| R1 | "View rooms" lands on the gallery, and rooms are about 2 screens down | The thing people came for is hidden. On phones it takes about 4 swipes | Link to `#roomsBody`, or add a sticky "From £60 · Choose a room" bar that jumps to the rooms |
| R2 | A ~19s search with only skeletons | People think it has hung and refresh, which starts the search again | Show "Checking live prices in London…" straight away, and after ~8s "Still searching — this can take up to 30 seconds" |
| R3 | Load-more failures are silent | The list just stops, and people think that's every hotel | Show a "Couldn't load more stays. Try again" row with a retry button |
| R4 | You can't change dates or guests on the hotel page | You have to go back, and the 19s search runs again | Make the subtitle ("11 Jan to 14 Jan · 2 adults") a "Change" link that opens the search with those values filled in |
| R5 | No statement on taxes or fees | People worry about extra charges at the hotel, which is the main reason they hesitate at checkout | Say "Total incl. taxes" (or which fees are paid at the hotel) on results, rate rows and the review dialog. *Confirm with the API what the rate includes* |
| R6 | Dorm rates for 2 adults: is "Bed in Dorm, £60" one bed or two? | People may book one bed for two | Show "for 2 guests" next to every rate total |
| R7 | The lead guest is taken from the card's billing name | A parent paying for an adult child gets their own name on the booking | Say so in the dialog: "The name on the card will be the lead guest." Or add a lead-guest name field |
| R8 | The confirmation says "finalising your room with the hotel" but not what happens if that fails | People worry while they wait for the email | Add: "If the hotel can't confirm, we'll refund you in full within X days." *Needs your policy* |
| R9 | The review dialog shows the raw room name: "Bed in Dorm (shared bathroom) (10 beds)" | Looks unpolished at the most sensitive moment | Use the cleaned name and the variant label the room card already shows |
| R10 | On phones, focusing the first name field scrolls the dialog title off-screen | People lose the "Review your booking" heading | Don't autofocus on touch devices, or pin the title at the top |

## Nice-to-haves
| # | Suggestion | Why |
|---|---|---|
| N1 | On phones, collapse the review summary to a single "£60 · 3 nights · Non-refundable" line with a "Details" toggle | The summary fills the whole first screen of the dialog |
| N2 | Remember the last search (destination, dates, guests) in `localStorage` | People returning to the homepage don't have to re-enter it |
| N3 | Show "Free cancellation until 9 Jan" on the results card as well as the rate | People decide on cancellation terms earlier than you'd expect |
| N4 | Keep the "Continue to secure payment" label on one line in the desktop dialog (it wraps now), e.g. make the dialog wider or shorten to "Continue to payment" | Tidier |

## Visual critique
**What draws the eye first:**
- Results: the hotel photo, then the price. That's correct for this stage.
- Hotel page: the big hero photo. That's fine for inspiration, but it pushes the decision (rooms) out of view. See R1.

**Hierarchy:** On the desktop rate row, the cancellation tag sits on the far left and the price and button on the far right. The eye jumps across about 700px to connect the terms to the price. Put the tag next to the price, or under the room name.

**Consistency:**
| Element | Issue | Fix |
|---|---|---|
| Room facility chips | UPPERCASE ("BEDSHEETS", "WI-FI") while result tags use sentence case ("Free breakfast") | Sentence case for all chips |
| Headings | "Filter Your Stay" is Title Case; the rest is sentence case | "Filter your stay" |
| Eyebrows | "Available stays" and "Rooms & Rates" repeat what the H1 already says | Drop them on these pages (DESIGN.md's open "one eyebrow per section" question) |
| Header button | "Edit Search" / "Back to results" / "Back to Site" | See the copy review: sentence case |

**Accessibility:**
- Contrast passes everywhere I checked. The ratios are listed in DESIGN.md.
- Buttons are 48px tall.
- Body text is 16px.
- The dialog traps and returns focus correctly.
- The gaps are the missing `aria-invalid` and per-field errors (C2), and no screen-reader announcement while the long search runs (R2: give the status text `role="status"`).

## What works well
- **The review step before Stripe.** Everything you're buying in one place, plus "Nothing is charged until you confirm there". This is the right call for trust.
- **The checkout error says you haven't been charged** and offers a way out (book through the team).
- **"Back to results" keeps your filters and sort.** Most sites get this wrong.
- **Filters** show counts per option and a price histogram, and the mobile sheet ends with "Show 24 stays".
- **Prices** show both the total and the per-night figure, and the total leads.
- **Confirmation** gives a short reference and an email link with the reference already filled in.

## Interaction consistency check
- Disclosure toggles behave the same everywhere: "Room details", "Read more", policies and room-type groups.
- Errors are inconsistent:
  - The search form shows inline field errors.
  - The contact form uses field errors plus a summary.
  - The review dialog only uses a summary line (C2).
  - Load-more uses nothing (R3).

## Verdict details
- Discoverability: CONCERNS (R1, R4)
- Flow completeness: CONCERNS (C1, C3)
- Error recovery: CONCERNS (C2, R3)
- Feedback and status: CONCERNS (R2, R8)
- Consistency: PASS with small fixes
