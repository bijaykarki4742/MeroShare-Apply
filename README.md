# MeroShare IPO Auto-Apply 🇳🇵

Automatically apply for IPO shares on [MeroShare](https://meroshare.cdsc.com.np) - supports multiple accounts, push notifications, and cron jobs.

Built with **Playwright** + **TypeScript**.

## Features

- ✅ Auto-applies for all open **Ordinary Shares** IPOs
- ✅ Skips already-applied IPOs
- ✅ Multiple account support (just add more entries in `.env`)
- ✅ Push notifications via [ntfy.sh](https://ntfy.sh) - **no account or API key needed**
- ✅ Timestamped log file (`meroshare.log`) for cron job debugging
- ✅ Properly exits
- ✅ Works on Windows, macOS, and Linux

## Quick Start

### 1. Install

```bash
git clone https://github.com/YOUR_USERNAME/mero-share-apply.git
cd mero-share-apply
npm install
npx playwright install chromium
```

### 2. Configure

```bash
cp .env.example .env
```

Edit `.env` with your MeroShare credentials:

```dotenv
HEADLESS=true

DP_1=19000
USERNAME_1=00614591
PASSWORD_1=Password1
CRN_1=00984478
SHARES_1=10
TXN_PASSWORD_1=1234
```

> **Where to find your DP number?**  
> Go to [MeroShare login page](https://meroshare.cdsc.com.np/#/login), click the DP dropdown, and note the number next to your broker/bank name (e.g. `19000` for Aakash Capital Limited).

### 3. Run

```bash
# Build and run
npm run build
npm start

# Or run directly in development mode (visible browser)
npm run dev
```

## Push Notifications (Optional)

Get instant status updates on your phone with **zero setup** using [ntfy.sh](https://ntfy.sh):

1. **Pick a unique topic name** (e.g. `meroshare-ram-xyz123`)
2. **Add to `.env`:**
   ```dotenv
   NTFY_TOPIC=meroshare-ram-xyz123
   ```
3. **Subscribe on your phone:**
   - Install the [ntfy app](https://ntfy.sh/) (Android / iOS)
   - Subscribe to your topic name
   - OR just open `https://ntfy.sh/meroshare-ram-xyz123` in a browser

That's it! You'll receive a push notification after each run with a summary of what was applied.

> ⚠️ **Choose a unique, hard-to-guess topic name** — anyone who knows your topic can see your notifications.

## Cron Job Setup

### Windows (Task Scheduler)

1. Open **Task Scheduler** → Create Basic Task
2. Set trigger (e.g. daily at 10:00 AM)
3. Action: **Start a program**
   - Program: `node`
   - Arguments: `D:\mero-share-apply\dist\main.js`
   - Start in: `D:\mero-share-apply`

### Linux / macOS

```bash
# Edit crontab
crontab -e

# Run daily at 10:00 AM Nepal time
0 10 * * * cd /path/to/mero-share-apply && node dist/main.js >> meroshare.log 2>&1
```

## Multiple Accounts

Add as many accounts as needed by incrementing the number:

```dotenv
DP_1=19000
USERNAME_1=00614591
PASSWORD_1=Password1
CRN_1=00984478
SHARES_1=10
TXN_PASSWORD_1=1234

DP_2=19000
USERNAME_2=02931239
PASSWORD_2=Password2
CRN_2=00984478
SHARES_2=10
TXN_PASSWORD_2=1234
```

## Logs

All runs are logged with timestamps to `meroshare.log` in the project root. Example:

```
[9/9/2026, 10:30:00 AM] Found 2 account(s). Starting automation...
[9/9/2026, 10:30:05 AM] Logged in successfully for account 00607571.
[9/9/2026, 10:30:12 AM] ✅ IPO applied successfully!
[9/9/2026, 10:30:15 AM] Script execution completed.
```

## Project Structure

```
mero-share-apply/
├── src/main.ts         # Source code
├── dist/main.js        # Compiled output (after npm run build)
├── .env                # Your credentials (never committed)
├── .env.example        # Template for new users
├── meroshare.log       # Runtime logs (auto-created)
├── package.json
└── tsconfig.json
```

## Security

- `.env` is in `.gitignore` — your credentials are **never** committed
- All credentials stay local on your machine
- No data is sent anywhere except to MeroShare and optionally ntfy.sh

## License

MIT
