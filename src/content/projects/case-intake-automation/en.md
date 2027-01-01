## The problem

Requests arrive wherever is closest. A form, an email, a message in a team channel, a note passed on after a call. Half finished, written differently, with very different urgency.

Then someone has to read each one, work out what it is, decide who owns it, and remember to chase it. That last part is where small teams lose time. An incomplete request sits in the queue looking exactly like a complete one. Follow-up depends on someone remembering. Later nobody can say why a case went where it went.

I wanted a small version of this that actually works. One private form, written rules, one record per request, one notification, a daily check for anything stalled.

## What it does

A private n8n form is the only way in, so every request arrives in the same shape. On submit the workflow builds a case ID, picks a category, sets a priority and an owner, writes a row to Google Sheets, and posts a card to Slack.

A second workflow runs once a day, reads every open case, and sends a reminder when one has stalled.

<figure class="diagram"><a href="/images/projects/case-intake-automation/architecture.svg"><img class="adapts" src="/images/projects/case-intake-automation/architecture.svg" alt="Architecture diagram: a private intake form feeds an n8n intake workflow that applies routing rules and writes a case to Google Sheets and a card to Slack; a separate daily n8n workflow reads open cases and sends reminders or escalations to Slack." /></a><figcaption>One private intake path creates the case and Slack card; a separate daily workflow reads those cases back to follow up.</figcaption></figure>

<a href="/images/projects/case-intake-automation/form.webp"><img src="/images/projects/case-intake-automation/form.webp" alt="The private intake form: requester name, email, source, summary, details, requested-by date, category hint and attachment URL" class="form-shot" /></a>

_Eight fields, four required. That was the minimum I needed to classify and route a request. Anything missing gets flagged instead of guessed._

## The rules

No model. Rules, so anyone working the queue can read a decision, argue with it, and change it.

| Category    | Matched when                                                                  | Owner                  |
| ----------- | ----------------------------------------------------------------------------- | ---------------------- |
| Access      | hint is Access, or the text contains login, access, permission, account       | Ops Access             |
| Billing     | hint is Billing, or the text contains invoice, payment, refund, charge        | Finance Ops            |
| Data        | hint is Data, or the text contains report, export, import, dashboard, sync    | Data Ops               |
| Logistics   | hint is Logistics, or the text contains delivery, shipment, schedule, address | Operations Coordinator |
| General Ops | nothing matched, so it falls back here                                        | Ops Triage             |

| Priority | Set when                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------- |
| High     | the requested date is today or tomorrow, or the text contains urgent, blocked, escalation, asap |
| Medium   | the requested date is within three days, or the category is Access or Data                      |
| Low      | no deadline pressure and no urgency language                                                    |

Priority and completeness are separate fields. An urgent request with no detail stays High and its status becomes Waiting for Info, so the queue says both things at once. My first version collapsed them into one "Needs Info" priority and threw the urgency away.

An explicit hint also beats a keyword, even across categories. Picking Data wins over the word invoice.

[![The intake workflow](/images/projects/case-intake-automation/canvas.webp)](/images/projects/case-intake-automation/canvas.webp)

_Form, normalisation, classification, case store, Slack card. The notes on the canvas are the reasoning, kept next to the logic._

## Proof it behaves

Six submissions through the live form. Five normal shapes, one that deliberately mixes signals.

| Test request                                      | Category    | Priority | Status           | Owner                  |
| ------------------------------------------------- | ----------- | -------- | ---------------- | ---------------------- |
| Payroll login blocked before Friday               | Access      | High     | New              | Ops Access             |
| Duplicate charge on October invoice               | Billing     | Low      | Waiting for Info | Finance Ops            |
| Confirm the revised warehouse address             | Logistics   | Low      | New              | Operations Coordinator |
| Weekly report needs a dashboard export            | Data        | Medium   | New              | Data Ops               |
| "Not sure who handles this one"                   | General Ops | Low      | New              | Ops Triage             |
| ASAP: invoice export is wrong, finance is blocked | Data        | High     | Waiting for Info | Data Ops               |

The second row is the one I care about. A billing complaint with no detail has no deadline and no urgency words, so it's Low and Waiting for Info — it lands with the owner who has to ask, instead of sitting in the queue looking ready.

The last row is what my first version got wrong. It says invoice, which points at Billing, but the requester picked Data and the hint wins. It also says ASAP with no detail, so it comes out High and blocked at once.

The table caught a real bug too. My first version treated "no requested date" as a large negative number, so undated requests looked overdue and came out High. Two of the six were wrong until I fixed it.

Timing: submit to Slack took 1.5 to 3.8 seconds across thirteen recorded runs, median 2.4. Almost all of it is the two API calls.

[![Case rows in Google Sheets](/images/projects/case-intake-automation/sheet.webp)](/images/projects/case-intake-automation/sheet.webp)

_The six cases as stored. The same row the reminder sweep reads the next day, and the same ID that shows up in Slack._

<a href="/images/projects/case-intake-automation/slack.webp"><img src="/images/projects/case-intake-automation/slack.webp" alt="The Slack notification" class="slack-shot" /></a>

_Owner, priority, status, requester and the routing reason, as posted._

## The follow-up

A notification isn't follow-through. The second workflow runs at 09:00, reads the open cases, and reminds when a case waits on the requester, when a High case has been open more than a day, or when any case is open more than three days.

[![The follow-up workflow](/images/projects/case-intake-automation/follow-up.webp)](/images/projects/case-intake-automation/follow-up.webp)

_The reminder goes out first, and the record is written only once Slack has accepted it. The third attempt is an escalation, not another nudge._

The record is written after the send, not with it. If Slack fails, nothing is written to `last_follow_up_at` or `follow_up_count`, and the next sweep tries again. Writing both at once would count a reminder that never arrived.

The cooldown came later: the sweep now waits 24 hours between reminders for a case. The first version ran hourly and fired on every qualifying case: 46 reminders against one case in under two days. A reminder that fires constantly is the same as no reminder.

## Decisions and tradeoffs

**Google Sheets instead of a database.** The sheet is inspectable by the people who work the queue, needs no infrastructure, and shows every case without a UI. No transactions, no permissions beyond the file, no audit log. I'd move to Postgres when two people need to update the same case.

**Rules instead of a language model.** A model would handle ambiguous requests more flexibly, but it needs evaluation and monitoring this demo doesn't have, and every decision becomes harder to defend. "Why did this go to Finance?" needs an answer that fits in a sentence.

**A private build with a public case study.** A live form means spam, rate limiting, and a public write path into a spreadsheet. None of that improves the part worth showing.

**A cap on reminders.** Three attempts, and the third is an escalation rather than a nudge. The case is marked Escalated so the sweep stops touching it. Automating the last mile is how you get a system that nags instead of one that hands back.

## What I'd harden for production

**Security.** Authentication and roles, so a requester can't see the queue and an owner can't reassign outside their category. An audit log with actor and timestamp on every status change.

**Delivery.** Retries and idempotency around the sheet write, because a duplicate case ID is worse than a failed write. Same gap on reminders: if Slack accepts and the sheet write fails, the next sweep sends it again.

**Operations.** Status sync from Slack, so closing a case happens where the conversation is. Validation on the form payload before the classifier. Alerting on the workflow itself, so a dead credential gets noticed that day.

## Project scope

This project is a working demonstration built with fictional data in a shared Google Sheet. It runs locally, is not deployed to production, and is not a case-management product. I built it to show the complete intake, routing and follow-up loop in a small, reproducible environment where every decision can be explained.
