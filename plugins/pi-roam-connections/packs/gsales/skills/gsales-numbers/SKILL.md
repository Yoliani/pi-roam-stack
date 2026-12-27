---
name: gsales-numbers
description: How to answer questions about offers, invoices, contracts, customers and articles from gSales correctly. Use before searching gSales, adding up amounts from it, or writing to a customer about an offer or invoice.
---

# Numbers from gSales

Pi only reads in gSales. To make, change, send or cancel something there, the person does it in gSales itself: say what to change and where.

## Finding the right record

- People say the number: invoice 2806, offer ang-2795a, customer s1198. Search with `number`, then use the `id` from the answer for positions and `get-…`. `id` and number are never the same.
- For a name, search customers by part of the company name first. If several fit, show them with number and city and ask.
- An offer's number is in `invoiceno`, as an invoice's is.

## Dates

- `created_from` includes its day, `created_before` doesn't. Last month, asked in December 2026: `created_from` 2026-11-01, `created_before` 2026-12-01.
- Overdue: `state` open and `due_before` today.
- An open offer whose `validuntil` is over has expired. Say so; gSales still calls it open.
- 0000-00-00 means no day is set.

## Adding up

- A page has 30. Compare `total` with what you have, and read the other pages before you add up, rank or say "all". With more than ten pages, narrow the search or tell the person first.
- If `total` is far higher than it should be, the search didn't narrow anything. Don't use the answer; say so.
- Say whether an amount is net (`netamount`) or gross (`amount`). For revenue use net and leave out canceled invoices.
- Don't add up different currencies. An empty `curr_symbol` is the company's own currency.
- An invoice's positions with `headline` 1 are section titles without a price. An offer's positions with `optional` 1 may not be in its sum.

## Writing the answer

- The person sees the table in the chat already. Say what follows from it: the sum, the oldest, what stands out, what to do next.
- Write numbers and dates as the person's language does: 1.234,50 € and 16.12.2026 in German.
- `custom1` to `custom3` are free fields each company uses its own way, often for a contact person, a period or a project. Read a few records before you say what they are.
- A reminder to a customer has the invoice number, its date, the amount with tax and the day it was due. Write it as a draft; the person sends it.
