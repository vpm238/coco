# User flows

## Rules the server enforces

The model cannot override these. One judgement is left to it: in a chat, it decides whether the person asked for a product.

| Rule | Where |
|---|---|
| No unasked offer in the first 7 days, within 3 days of a rough day, or within 14 days of the last offer | `Companion.offerBlock` |
| Symptoms that need a doctor pause all product advice | `Store.referral` |
| Words that suggest danger get a crisis line at once, before any model runs | `soundsInDanger` |
| One moment a day at most, and none repeats. Comfort may be the second | `Companion.moment` |
| Photos are compared only when they are at least 28 days apart | `Coach.checkIn` |
| Product copy and offers may not claim to treat or regrow hair | `findDrugClaim` |
| A suggestion stays on the Shelf until the person says yes | `GET /me/today` |
| The person always approves and pays | `POST /me/shipments/:id/approve` |

## Flows

1. **Arrive.** Reason, a reply to it, practical details, three promises, separate consent to store and to share.
2. **A minute a day.** Mood adds a strand to the drawing. A missed day is never shown. The photo is optional.
3. **Talk.** Feelings first. The agent can lay out a look, steps, a barber card or quick replies as an A2UI v1.0 surface.
4. **What you take.** The person enters it or mentions it. The app reminds, counts and warns before it runs out. It never advises on it.
5. **An offer.** Suggest, decide, pay on the store's page, pack, ship, patch test, check for irritation, refill.
6. **A hard day.** Offers stop. The only card is an invitation to talk.
7. **Story.** Photos stay covered until opened. First and latest sit side by side only after a month.

## Moments, in order of priority

support, arrival, reaction, late, med_refill, shedding (days 10 to 45 of minoxidil),
valley (days 85 to 125), event (14 days ahead), chapter (each 28 days of photos), box.
Their wording lives in `server/src/companion.ts` and should be reviewed by a clinician.
