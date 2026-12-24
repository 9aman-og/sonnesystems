/* Invented meeting notes for testing the promise finder. No real people or companies.
   Each expected line is [who, words that must be in the task, date].
   who: 'me', a name, or null when the notes do not say. date: null when absent or unclear.
   What counts: someone took on, or was given, a specific thing to do. A promise with a
   condition counts. Questions, ideas, wishes, refusals and finished work do not.
   Notes are read as if written on Thursday 24 December 2026 unless they carry a date.
   "tune" notes were used while writing the finder. "fresh" notes were written at the
   same time and first run only after the finder was finished. */
module.exports = [
{set: 'tune', name: 'Weekly product sync', text: `Weekly sync
Attendees: Priya, Sam, me

- Sign-up numbers are up 4 percent on last week
- Priya will send the revised budget by Friday
- Sam to check the export bug with support
- I'll draft the release notes tomorrow
- We talked about moving the call to mornings, no decision
- Sam won't be able to join on Monday`,
 want: [['Priya', 'revised budget', '2026-12-25'], ['Sam', 'export bug', null], ['me', 'release notes', '2026-12-25']]},

{set: 'tune', name: 'Minutes with action section', text: `Community garden committee, minutes

The treasurer reported a balance of 412. The shed roof was repaired in November.

Action items
1. Leila: order compost for the raised beds (by 8 January)
2. Marcus to ask the council about the water meter
3. Print new membership cards
4. Joan - collect the spare keys from the hall, due 30 December

Next meeting will be on 14 January.`,
 want: [['Leila', 'order compost', '2027-01-08'], ['Marcus', 'water meter', null], [null, 'membership cards', null], ['Joan', 'spare keys', '2026-12-30']]},

{set: 'tune', name: 'Call transcript', text: `Dana: Thanks for joining. How is the landing page?
Omar: Nearly there. I'll share the new copy with you by Tuesday.
Dana: Great. Can you also check the mobile menu?
Omar: Sure, I'll look into the mobile menu tomorrow.
Dana: And I'm going to call the photographer this afternoon.
Omar: Sales are up, by the way.
Dana: Nice. Let me find out when the invoice was paid.`,
 want: [['Omar', 'new copy', '2026-12-29'], ['Omar', 'mobile menu', '2026-12-25'], ['Dana', 'photographer', '2026-12-24'], ['Dana', 'invoice was paid', null]]},

{set: 'tune', name: 'Email after a call', text: `Hi Tomas,

Thanks for the call today. I will send you the signed contract by Monday, and I'll include the updated price list.

Could you confirm the delivery address? Your colleague Ines promised to send the floor plan before Wednesday.

If the plan looks right, we'll book the installers for 12 January.

Best wishes,
Nora`,
 want: [['me', 'signed contract', '2026-12-28'], ['me', 'price list', null], ['Ines', 'floor plan', '2026-12-29'], [null, 'installers', '2027-01-12']]},

{set: 'tune', name: 'Shorthand', text: `mtg w/ supplier
- they can do 200 units
- me: send PO tmrw
- Kofi: chase shipping quote asap
- price ok
- lead time 3 wks
- need to decide on packaging`,
 want: [['me', 'send PO', '2026-12-25'], ['Kofi', 'shipping quote', null], [null, 'packaging', null]]},

{set: 'tune', name: 'Retro', text: `Sprint retro

What went well: the deploy was smooth and Ana fixed the login bug.
What did not: tests were slow again.

Decisions:
Ben agreed to split the test suite before 4 January. Ana needs to write down the deploy steps.
We should think about a new name for the staging server.
Nobody wants to own the wiki yet. Someone needs to update the on-call list.`,
 want: [['Ben', 'test suite', '2027-01-03'], ['Ana', 'deploy steps', null], [null, 'on-call list', null]]},

{set: 'tune', name: 'Checkbox list', text: `# Offsite planning

- [x] Book the train (Mei)
- [ ] Mei: reserve the hotel by 5 January
- [ ] @Luca send dietary needs to the kitchen
- [ ] Buy name badges
- [x] Agree the dates

Budget is 3,000. The venue will provide lunch.`,
 want: [['Mei', 'reserve the hotel', '2027-01-05'], ['Luca', 'dietary needs', null], [null, 'name badges', null]]},

{set: 'tune', name: 'Table of actions', text: `Safety walk 2026-12-22

| Owner | Action | Due |
| --- | --- | --- |
| Grace | Replace the fire door sign | 2027-01-04 |
| Ivan | Test the alarm in block B | 29 December |
| | Repaint the bay lines | |`,
 want: [['Grace', 'fire door sign', '2027-01-04'], ['Ivan', 'alarm in block B', '2026-12-29'], [null, 'bay lines', null]]},

{set: 'tune', name: 'Landlord call', text: `Rang the landlord about the boiler. He said he will send a plumber next week. I need to email him photos of the leak tonight. The rent stays the same until June. He might replace the carpet.`,
 want: [[null, 'plumber', null], ['me', 'photos of the leak', '2026-12-24']]},

{set: 'tune', name: 'Two people in one line', text: `Kick-off notes
Sam and Priya will prepare the demo for 6 January.
Priya will book the room and Tom will invite the client.
Tom said he would record the session.
The demo will take twenty minutes.`,
 want: [[null, 'prepare the demo', '2027-01-06'], ['Priya', 'book the room', null], ['Tom', 'invite the client', null], ['Tom', 'record the session', null]]},

{set: 'tune', name: 'Nothing promised', text: `Lunch talk notes
The speaker showed how batteries age. Heat is the main cause. Prices will fall over the next decade, she thinks.
Interesting question from the back about recycling.
Would be nice to visit the lab one day.`,
 want: []},

{set: 'tune', name: 'Unclear dates', text: `Budget review
Hana will update the forecast by next Friday.
Raj will send the vendor list soon.
Hana to share the draft on 3/4.
I'll finish the summary by end of the week.
Raj will call the bank on Monday or Tuesday.`,
 want: [['Hana', 'update the forecast', null], ['Raj', 'vendor list', null], ['Hana', 'share the draft', null], ['me', 'finish the summary', null], ['Raj', 'call the bank', null]]},

{set: 'tune', name: 'School parents', text: `Parents evening follow up
- Mr Patel will send home the reading list on Monday.
- I have to sign the trip form by 7 January.
- Trip costs 15 and leaves at 8:30.
- Zoe's reading is much better than last term.
- Ask Ella's mum about the car share.`,
 want: [['Mr Patel', 'reading list', '2026-12-28'], ['me', 'trip form', '2027-01-07'], [null, 'car share', null]]},

{set: 'tune', name: 'Finished and cancelled work', text: `Status round
Carlos sent the invoice yesterday.
Carlos will no longer run the survey.
Yuki has finished the icons.
Yuki will export the icons as SVG tomorrow.
We decided not to buy the plugin.
I don't need to update the calendar any more.`,
 want: [['Yuki', 'export the icons', '2026-12-25']]},

{set: 'tune', name: 'Body and summary repeat', text: `Partnership call, 21 December 2026

Elena will send the draft agreement by Wednesday. We went through the pricing in detail. I said I would check the tax question with our accountant.

Summary of actions:
- Elena: send draft agreement (Wed 23 Dec)
- Me: check tax question with accountant
- Elena to introduce us to the support lead`,
 want: [['Elena', 'draft agreement', '2026-12-23'], ['me', 'tax question', null], ['Elena', 'support lead', null]]},

/* ------------------------------------------------------------------ fresh */

{set: 'fresh', name: 'Clinic operations', text: `Clinic ops huddle, 23 December 2026
- Waiting times down to 14 min average
- Farah will rewrite the reminder text by 30 December
- Dr Lind to approve the new consent form
- I will order more gloves today
- Two chairs in room 3 are broken
- Farah is going to train the new receptionist on Monday`,
 want: [['Farah', 'reminder text', '2026-12-30'], ['Dr Lind', 'consent form', null], ['me', 'gloves', '2026-12-23'], ['Farah', 'receptionist', '2026-12-28']]},

{set: 'fresh', name: 'Film crew', text: `Shoot planning
Location is confirmed for the 11th. Weather looks fine.

To do:
* Nadia - charge all batteries
* Pim: get parking permits by 6 Jan
* confirm catering numbers
* Pim to hire a second van

Call time will be 6am.`,
 want: [['Nadia', 'batteries', null], ['Pim', 'parking permits', '2027-01-06'], [null, 'catering numbers', null], ['Pim', 'second van', null]]},

{set: 'fresh', name: 'Sales call transcript', text: `Ruth: So you have about forty stores?
Client: Forty two. We will open three more in spring.
Ruth: Got it. I'll put together a quote for forty five and send it over by Wednesday.
Client: Perfect. I'll ask our IT person about single sign on.
Ruth: Could you also share last year's volumes?
Client: Yes, I can send those tomorrow.
Ruth: Lovely. Talk soon.`,
 want: [['Ruth', 'quote', '2026-12-30'], ['Client', 'single sign on', null], ['Client', 'send those', '2026-12-25']]},

{set: 'fresh', name: 'Thesis supervision', text: `Supervision meeting
Prof. Okafor thinks chapter 2 is too long. She will read chapter 3 over the holidays.
I agreed to cut chapter 2 to 20 pages by 15 January.
I also need to rerun the second experiment with the corrected seed.
She suggested looking at survey methods.
The defence will probably be in June.`,
 want: [[null, 'read chapter 3', null], ['me', 'cut chapter 2', '2027-01-15'], ['me', 'second experiment', null]]},

{set: 'fresh', name: 'Shop team chat', text: `Jo: till 2 is still down
Ravi: ok I'll call the engineer now
Jo: also we're out of receipt rolls
Ravi: I will pick some up tomorrow morning
Jo: thanks. I'm covering Sunday btw
Mina: can someone open up on Saturday?
Jo: I can open on Saturday`,
 want: [['Ravi', 'engineer', null], ['Ravi', 'pick some up', '2026-12-25'], ['Jo', 'open', '2026-12-26']]},

{set: 'fresh', name: 'Board minutes, formal', text: `MINUTES OF THE BOARD

1. Apologies were received from Mr Hale.
2. The accounts were approved.
3. It was agreed that Ms Ortega would circulate the risk register by 11 January 2027.
4. Mr Brandt undertook to obtain three quotations for the lift repair.
5. The chair will write to the members about the fee change.
6. The matter of the car park was deferred.`,
 want: [['Ms Ortega', 'risk register', '2027-01-11'], ['Mr Brandt', 'three quotations', null], [null, 'write to the members', null]]},

{set: 'fresh', name: 'Design review', text: `Design review (home page)

Feedback: heading too small on phones, photo loads slowly.

Lotte will try a larger heading and post screenshots by Tuesday.
Wes offered to compress the images.
Maybe we could drop the carousel.
Lotte asked whether the footer is final. It is not.
I'll write the alt text.`,
 want: [['Lotte', 'larger heading', '2026-12-29'], ['Wes', 'compress the images', null], ['me', 'alt text', null]]},

{set: 'fresh', name: 'Family planning', text: `Mum's 70th
Aunt Rosa is making the cake. Peter will book the restaurant before the 3rd of January. I'm in charge of the playlist. We still have to choose a present. Invitations went out last week. Dad must not find out!`,
 want: [['Aunt Rosa', 'cake', null], ['Peter', 'restaurant', '2027-01-02'], ['me', 'playlist', null], [null, 'present', null]]},

{set: 'fresh', name: 'Incident review', text: `Incident review: checkout outage

Timeline
10:02 alerts fired
10:09 Theo rolled back
10:15 recovered

Follow-ups
- Theo: add an alert for queue depth, due 2027-01-08
- Write a customer note (owner: Bea, due 28 Dec)
- Bea will review the runbook with Theo next month
- Consider a second region`,
 want: [['Theo', 'queue depth', '2027-01-08'], ['Bea', 'customer note', '2026-12-28'], ['Bea', 'runbook', null]]},

{set: 'fresh', name: 'Hiring debrief', text: `Debrief on the two candidates. Everyone preferred the second one.
Aisha will call her references on Monday and let us know the same day.
HR to send the offer letter once the references are done.
I'll tell the first candidate by Tuesday evening.
Start date could be 1 February.`,
 want: [['Aisha', 'references', '2026-12-28'], ['HR', 'offer letter', null], ['me', 'first candidate', '2026-12-29']]},

{set: 'fresh', name: 'Volunteer handover', text: `Handover with Greta
She showed me the donor spreadsheet. Passwords are in the safe.
I promised to thank the December donors this week. Greta is going to email me the template tonight.
Greta: remember that the bank closes at 3.
Neither of us will touch the old website.`,
 want: [['me', 'thank the December donors', null], ['Greta', 'template', '2026-12-24']]},

{set: 'fresh', name: 'Long messy paragraph', text: `ok so quick recap, we met with the printer people and they were nice, Hugo is going to send them the final PDF by 29 december and I have to pay the deposit tomorrow, they said it takes ten days. also Hugo will ask about recycled paper. the old printer was 20% more expensive`,
 want: [['Hugo', 'final PDF', '2026-12-29'], ['me', 'deposit', '2026-12-25'], ['Hugo', 'recycled paper', null]]},

{set: 'fresh', name: 'Questions and wishes only', text: `Ideas session
What if we ran the workshop online?
Kim would like to try a podcast.
It would be great if the library let us use the hall.
We could ask for sponsors at some point.
Will Dev finish the site in time? Nobody knows.
Kim hopes to visit in March.`,
 want: []},

{set: 'fresh', name: 'Construction site', text: `Site meeting no. 14, 22 December 2026

Electrics: Marek will finish the second floor by 8 January.
Plumbing: delayed, waiting for parts. Supplier promised delivery on 4 January.
Roof: done.
Safety: helmets missing again. Foreman to remind everyone at the Monday briefing.
Client will choose the tiles by 15 January.`,
 want: [['Marek', 'second floor', '2027-01-08'], ['Supplier', 'delivery', '2027-01-04'], ['Foreman', 'remind everyone', null], ['Client', 'tiles', '2027-01-15']]},

{set: 'fresh', name: 'Notes with names after the task', text: `Newsletter 12

Next steps
- Collect three member stories (Ola)
- Fix the broken header image - Finn, Friday
- Proofread everything: Ola and Finn
- Send to the printer on 7 January @Ola
- Subscribers: 1,204`,
 want: [['Ola', 'member stories', null], ['Finn', 'header image', '2026-12-25'], [null, 'Proofread', null], ['Ola', 'printer', '2027-01-07']]},

/* ------------------------------------------------------------------ final: written after the finder was fixed, run once */

{set: 'final', name: 'Conference booth', text: `Booth debrief 24 Dec

Good traffic on day one, quiet on day two. We ran out of leaflets by noon.

Shreya said she'd follow up with the twelve leads from the badge scanner by the 29th. Kunal will ship the booth back on Monday. I'm going to write up what visitors asked about.
We might skip the event next year.
Kunal: can you get the banner cleaned too? He said yes.`,
 want: [['Shreya', 'twelve leads', '2026-12-29'], ['Kunal', 'ship the booth', '2026-12-28'], ['me', 'visitors asked', null]]},

{set: 'final', name: 'Lowercase quick notes', text: `call with ines 24/12
ines will sort the insurance papers
i need to get three quotes for the van by 5 jan
van must be electric if possible
ines not keen on leasing
i'll text her the shortlist on sunday`,
 want: [['Ines', 'insurance papers', null], ['me', 'three quotes', '2027-01-05'], ['me', 'shortlist', '2026-12-27']]},

{set: 'final', name: 'Clinic admin with dashes', text: `Practice meeting

ACTIONS
- Omar to renew the software licence - 31 December
- Reception: put up the holiday hours sign (today)
- Omar/Beth to review the triage form
- Beth: training budget, ask finance by 10 Jan
- Phones - no change`,
 want: [['Omar', 'software licence', '2026-12-31'], ['Reception', 'holiday hours', '2026-12-24'], [null, 'triage form', null], ['Beth', 'finance', '2027-01-10']]},

{set: 'final', name: 'Interview transcript', text: `Lena: So where are we with the grant?
Fred: The form is half done. I'll have the budget section ready by Monday.
Lena: Perfect, and I will ask the dean for the support letter.
Fred: She's away until the 4th.
Lena: Then I'll email her on the 4th.
Fred: I could also write the abstract, but I'm not sure I have time.
Lena: Leave that, Kay will do the abstract.`,
 want: [['Fred', 'budget section', '2026-12-28'], ['Lena', 'support letter', null], ['Lena', 'email her', '2027-01-04'], ['Kay', 'abstract', null]]},

{set: 'final', name: 'Client summary email', text: `Dear all,

Thank you for your time yesterday. To summarise what we agreed:

1. Northside will provide the site drawings by 6 January 2027.
2. We will prepare a first concept within two weeks of receiving them.
3. Ms Adeyemi will confirm who signs off the budget.
4. Payment terms remain 30 days.

I will schedule the next call for the week of 18 January.

Kind regards,
Tess`,
 want: [['Northside', 'site drawings', '2027-01-06'], [null, 'first concept', null], ['Ms Adeyemi', 'signs off the budget', null], ['me', 'next call', null]]},

{set: 'final', name: 'House share', text: `House meeting
Bins: Jonas forgot again, he will do them this Friday.
Wifi: Mira's going to ring the provider tomorrow.
Kitchen: everyone cleans up after themselves.
Bills: I'll split the gas bill tonight and send everyone their share.
Party on the 31st is on.`,
 want: [[null, 'do them', '2026-12-25'], ['Mira', 'ring the provider', '2026-12-25'], ['me', 'gas bill', '2026-12-24']]},

{set: 'final', name: 'Research lab', text: `Group meeting

Tariq showed new results, the effect holds with 40 samples. Next he will repeat it with the older batch. Chen promised to share the analysis script by the end of the day. Prof wants a one page summary from Tariq by Tuesday. Freezer 2 is making a noise, so Chen will ring maintenance.`,
 want: [[null, 'older batch', null], ['Chen', 'analysis script', '2026-12-24'], ['Tariq', 'one page summary', '2026-12-29'], ['Chen', 'maintenance', null]]},

{set: 'final', name: 'Football club', text: `Committee 22 December 2026
Kit order arrives in January.
Dev has offered to coach the under tens. Sana to collect subs before 1 January.
Pitch fees are going up, Dev will speak to the council.
We need two more referees.
Sana will not run the raffle this year. Whoever is free will drive the minibus.`,
 want: [['Dev', 'coach the under tens', null], ['Sana', 'collect subs', '2026-12-31'], ['Dev', 'council', null], [null, 'minibus', null]]},

{set: 'final', name: 'Support handover', text: `Handover night to day
Ticket 4412 waiting on customer.
Ticket 4418: Bo is chasing the courier, will update by 11:00.
Printer in bay 2 jammed, fixed.
Day team please restart the backup job.
Bo will be off from Friday.`,
 want: [['Bo', 'courier', null], [null, 'backup job', null]]},

{set: 'final', name: 'Wedding planning', text: `With Ade and Ruth at the venue. The hall holds 120. Ade will pay the deposit by Dec 30 and Ruth is choosing flowers. The band wants a parking space. I told Ruth I would pick up the dress on 9 January. Final numbers are due on 1 March, Ade to send them.`,
 want: [['Ade', 'deposit', '2026-12-30'], ['Ruth', 'flowers', null], ['me', 'dress', '2027-01-09'], ['Ade', 'send', '2027-03-01']]},

/* ------------------------------------------------------------------ last: written after the second round of fixes, run once */

{set: 'last', name: 'Agency status', text: `Status call, 24 December 2026

Ad copy: approved. Ivy will upload the final files tonight.
Landing page: Rob found two broken links and will fix them before Monday.
Budget: client asked for a breakdown. I'll prepare one by 4 January.
Next campaign: brainstorm in the new year, nobody assigned.`,
 want: [['Ivy', 'final files', '2026-12-24'], ['Rob', 'fix', '2026-12-27'], ['me', 'prepare', '2027-01-04']]},

{set: 'last', name: 'Pupil support plan', text: `Meeting about Noor's support plan
Present: Mrs Hall, Mr Quist, me

Noor settles better in the mornings. Mrs Hall will move her maths group to first period from Monday. Mr Quist is to write to the speech therapist and copy me in. I'd like to see a weekly summary. We agreed to meet again on 21 January.
I will practise the word list with Noor at home.`,
 want: [['Mrs Hall', 'maths group', null], ['Mr Quist', 'speech therapist', null], ['me', 'word list', null], [null, 'meet again', '2027-01-21']]},

{set: 'last', name: 'Numbered next steps', text: `Next steps
1) Zane to compare hosting prices, end of next week
2) Yara - sign the lease (Jan 5th)
3) Book a movers' van
4) Zane + Yara: pack the archive
5) Phone line, Yara, 30/12/2026`,
 want: [['Zane', 'hosting prices', null], ['Yara', 'sign the lease', '2027-01-05'], [null, 'van', null], [null, 'archive', null], ['Yara', 'phone line', '2026-12-30']]},

{set: 'last', name: 'Podcast planning chat', text: `Mo: episode 9 is recorded
Mo: I'll edit it over the weekend
Tess: ace. want me to do the show notes?
Mo: yes please
Tess: ok will do, by tuesday
Mo: also we need a guest for 10
Tess: I'll ask my cousin, she runs a bakery`,
 want: [['Mo', 'edit', null], ['Tess', 'show notes', '2026-12-29'], ['Tess', 'cousin', null], [null, 'guest', null]]},

{set: 'last', name: 'Accountant call', text: `Spoke to the accountant. She needs last year's receipts from me by 10 January. She will file the return as soon as she has them. The fee is 300. I must also register the new address with the tax office. VAT stays the same.`,
 want: [['me', 'receipts', '2027-01-10'], [null, 'file the return', null], ['me', 'new address', null]]},

{set: 'last', name: 'Engineering standup', text: `Standup
Pavel - yesterday: search filter. today: pagination. blocked: no
Inga - waiting on API keys. Pavel will send them this afternoon.
Me - reviewing two pull requests, then I'll merge the header change
Release is Tuesday. Inga owns the release checklist.`,
 want: [['Pavel', 'send', '2026-12-24'], ['me', 'header change', null], ['Inga', 'release checklist', null]]},

{set: 'last', name: 'Village hall', text: `Hall committee
It was cold, the heating must be looked at. Colin knows an engineer and will give him a call. Bookings for spring are open. Pat has agreed to run the quiz on 16 January. Raffle prizes are needed by then. Pat asked Colin to check the fire extinguishers.`,
 want: [[null, 'heating', null], ['Colin', 'call', null], ['Pat', 'quiz', '2027-01-16'], [null, 'raffle prizes', '2027-01-16'], ['Colin', 'fire extinguishers', null]]},

{set: 'last', name: 'Travel plans', text: `Trip to the coast w/ Ben and Ola
- Ben's sorting the hire car
- Ola will check ferry times by Sunday
- I'm bringing the tent
- leave Saturday 2 January at 7am
- dog stays with Ben's sister
- still need to book the campsite!`,
 want: [['Ben', 'hire car', null], ['Ola', 'ferry times', '2026-12-27'], ['me', 'tent', null], [null, 'campsite', null]]},

{set: 'last', name: 'Vendor negotiation', text: `Call with the print supplier, 23 Dec 2026
They offered 5 percent off if we commit for a year. We said we would think about it. Dana from their side will email revised terms by the 30th. Until then the old price applies. I promised an answer in the first week of January. Gita should probably join the next call.`,
 want: [['Dana', 'revised terms', '2026-12-30'], ['me', 'answer', null]]},

{set: 'last', name: 'Choir rehearsal', text: `Rehearsal notes. Altos were flat in bar 40. Concert is on 9 January at St Mary's. Everyone must learn page 12 by the next rehearsal. Nils will bring the music stands and Freya will print the programmes by Thursday 7 January. Tickets: 60 sold. Freya thinks we can sell 80.`,
 want: [[null, 'page 12', null], ['Nils', 'music stands', null], ['Freya', 'programmes', '2027-01-07']]}
];
