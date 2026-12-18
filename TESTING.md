# Testing Reportable (5 minutes)

## Before you start

- **[Install Reportable](https://developer.atlassian.com/console/install/c2dceeac-a790-4696-97fd-345ead7a07c9?signature=AYABeIhCSU69PDNTuzOPH4CPAywAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB8soZmrav9A0%2FWgo56JHevgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDIgScBk3crtPVLh9SQIBEIA7dJTHWVq78b5aKSTlypJG6a%2BNzhkR6T%2BBeGh8zgrxRSvjWWUmmfrUrOVNFsyxSgdLdmANBv5F9psOtfAAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH9%2FMUqlW1Ili8G9aMj%2F4WLAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM5rlz8x34Tp6CXPO%2BAgEQgDtX8UR78rdEXAitJ0zXVoJ0%2BOeFiFxFBWJzSiFpkGJis7x3jXgCQWyVINGdDwOtjsyHwgao2lzK1YwxGQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAedOyrpwa8q0R7bpdxFmZdoAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwMUNN28aV5C9XAIPoCARCAOyFCauSWOSFh11HIfhFs0JK0bJ1M0yOETN30F9rQL3%2FCwz2KwgRi5yrU%2BnqVJZzFxyXSZ7SWnjNQTn5vAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKh224BOdscKvMnntkCWq0L%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIXLHP1nKtj9E88gUCw%2BhuNPb3hHo78tnifDut4rJdslDs%2BEBOI3itekYaGrz39BPLbtH8RXaqHBDRgFmw1nru9qXY%3D&product=jira&product=confluence)**: one link installs it on both **Jira** and **Confluence** on the same site.
- The Rovo agent needs a **Rovo-enabled site**, such as the Codegeist development site from `forge site provision`. Everything else works on any Jira Cloud site.
- You need a Jira project you can create issues in (a Jira Service Management project is best) and a Confluence space you can create pages in.

## 1. Load the sample (1 minute)

1. In Jira, open **Apps → Reportable**.
2. Under **Sample fintech demo**, choose a project and click **Load sample fintech**. This creates three sample incidents:
   - a card-auth latency spike from March, judged **not reportable** (no personal data);
   - a marketing-site outage, **not reportable**;
   - the incident marked **start here**: card-auth errors where BVN values may be visible in logs.
3. Under **Filing space**, choose a Confluence space and click **Save**.

## 2. Watch a verdict reopen (1 minute)

1. Open the **start here** incident. In the **Reportable** panel you see DORA, the Cybercrimes Act and the merchant contract as reportable, with clocks running.
2. Under **Similar incidents**, note the March incident: same service, judged not reportable because no personal data was exposed.
3. Under **Incident facts**, click **Edit** and change **Personal data affected** to **Yes**.
4. Expected: NDPA and GDPR change to **reportable**, a banner says a confirmed verdict was **reopened** (No → Yes), and two new 72-hour clocks start. **Similar incidents** now lists what differs.
5. Click **Confirm verdicts**.

## 3. File and follow the chain (1 minute)

1. On **DORA → Initial notification**, click **Mark filed**, then **Yes, filed**. (Filed by mistake? Click **Undo**.)
2. Expected: it shows **Filed**, and the **Intermediate report** clock starts, due 72 hours after that filing.
3. Click **What-if simulation**, change any fact, and see the verdicts change without anything being saved. Click **Exit simulation**.

## 4. Filing pack (1 minute)

1. In the panel, click **Create filing pack**, then **Open filing pack**.
2. Expected: a Confluence page with the overview, obligations and verdicts, deadlines, facts relied on, precedents considered, draft notices and decision history. The Jira issue now links to it.
3. Change a fact, click **Update filing pack**: the same page gets a new version.

## 5. Overview and Rovo (1 minute)

1. Open **Apps → Reportable**: **Open deadlines** lists every running or overdue deadline, most urgent first. Try **Mark filed** from here.
2. Open Rovo Chat, choose the **Reportable** agent, and ask:
   - *What's due in the next 24 hours, and who owns it?*
   - *Why does this incident need a notification?* (from inside the incident)
   - *Have we seen an incident like this before?*
   - *Simulate a card-auth incident with personal data in NG and EU*
3. Expected: due times and verdicts match the panel exactly.

## Clean up

**Apps → Reportable → Remove sample data** deletes the three sample issues and their Reportable data. Filing-pack pages stay in Confluence; delete them there if you want.

## Automated tests

```bash
npm test
```

16 tests cover the rules engine: tri-state verdicts, earliest-limit deadlines, follow-up clocks after filing, overdue and late filings, escalation levels, month arithmetic, drift and what-if.
