# Permanent Record (Fangorn): setup and operations

When staff post council minutes, a public notice or a news item, the site computes the
document's SHA-256 fingerprint and files it, with public metadata, in the city's repos on
[Fangorn](https://fangorn.network). Each filing is settled on **Base mainnet**, a production
public ledger. Anyone can re-hash a posted PDF and check it against what the city filed.

From August to December 2026 this ran on a test network (Arbitrum Sepolia). See "The move to
mainnet" below.

## Rules (deliberate, don't change casually)

- **Fingerprints only.** Document bytes and text are never sent. Filings can't be deleted by
  anyone. A PDF posted by mistake can still be pulled from Supabase.
- **Never blocking.** A filing that fails never fails an upload. The row is marked `failed`
  and the hourly sweep retries it.
- **Off without a token.** With no `FANGORN_TOKEN`, nothing is filed and rows wait as `pending`.
- **Mainnet only.** Before filing, the site asks the view which network it is on and refuses
  anything but `base`.
- **Edits are versions.** A changed news item is filed again with `supersedes_sha256`. Minutes
  and notices don't change once posted: if a PDF stops matching its fingerprint, the sweep
  holds it back and says so in `anchor_error`.

## How it works

```
admin upload ─► tryAnchorRecord ─┐
                                 ├─► @fangorn-network/logbook ─► the city's Fangorn view ─► Base
hourly sweep ─► sweepRecords ────┘        (FANGORN_TOKEN)          (signs, relays, pays the fee)
```

| Where | What |
|---|---|
| `src/lib/fangorn-anchor.js` | Fingerprints, payloads, filing one record or many |
| `src/lib/anchor-sweep.js`, `src/app/api/cron/file-records` | The sweep and its route |
| `supabase-fangorn-mainnet.sql` | Columns, the sweep's secret, the hourly `file-records` job |
| `src/components/AnchorBadge.jsx` | "Filed in the permanent record" on minutes and notices |
| `src/app/government/records/page.js` | The public explainer, with the city's publisher address |

Repos: `piedmont-minutes`, `piedmont-notices`, `piedmont-news`. A record's id is its Supabase
row id. The site holds no wallet key, no funds and no storage account. Fangorn's free tier is
500 publishes a month, and one sweep of up to 40 records is at most three.

## Setup

1. Sign in at fangorn.network with an email the city will keep. That account **is** the city's
   publishing identity.
2. Account → Views → New view. Name `piedmont-city-records`, public, following the three repos
   above under the account's own address.
3. Open the connect link and approve it. It gives a grant that can publish to those three repos
   and nothing else:
   `https://fangorn.network/#/connect?app=https%3A%2F%2Ffangorn.network%2Fapps%2Fpiedmont-city-records&repos=piedmont-minutes%2Cpiedmont-notices%2Cpiedmont-news&name=Piedmont+City+Records`
4. In Vercel (project `city-of-piedmont`), add the grant as `FANGORN_TOKEN`, Production only,
   and redeploy. If the view has another name, also set `FANGORN_VIEW_URL`.

Don't use an account token ("Everything") here: it reaches the whole account, spending included.

The sweep files whatever is waiting at 23 minutes past the hour. To run it now:

```sql
select public.file_records_call();                                  -- null: nothing is waiting
select status_code, content from net._http_response order by id desc limit 1;
```

## Operations

- **Where things stand:**
  `select anchor_status, anchor_network, count(*), max(anchor_error) from minutes group by 1, 2;`
  (also `public_notices`, `news`).
- **Statuses:** `pending`, `anchored`, `failed` (see `anchor_error`), `skipped` (set by hand to
  leave a record out).
- **A leaked token** can add, replace or remove entries in the three repos under the city's
  name (earlier versions stay on the ledger). It can't spend or touch anything else. Approve the
  connect link again: the new grant replaces the old one.
- **Moving to another Fangorn account:** set `anchor_network = null` on the rows and the sweep
  files everything under the new address. The old filings stay where they are.

## The move to mainnet

- Every record filed on the test network is filed again on Base. The old filing is kept in
  `anchor_prior`, and in the new record as `earlier_filing`.
- Until a record's new filing lands, its badge keeps linking to the test network.
- Records are downloaded and hashed again before filing.
- Once `select count(*) from minutes where anchor_network <> 'base'` is 0 (and the same for the
  other two tables), delete `FANGORN_PRIVATE_KEY`, `FANGORN_PINATA_JWT`,
  `FANGORN_PINATA_GATEWAY` and `FANGORN_APP_ID` from Vercel. Keep the old key somewhere safe:
  it proves who made the test filings.

The council minutes search (`README-MEETING-SEARCH.md`) is separate. It is a static index served
by this site and isn't on any network.
