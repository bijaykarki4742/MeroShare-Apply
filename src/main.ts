import { chromium, Browser, Page } from 'playwright';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';

dotenv.config();

// Logging into the file meroshare.log
const LOG_FILE = path.join(__dirname, '..', 'meroshare.log');

/**
 * Logs a message to the console and appends it to the meroshare.log file.
 * @param {string} message - The message to log.
 */
function log(message: string) {
  const timestamp = new Date().toLocaleString('en-US', { timeZone: 'Asia/Kathmandu' });
  const line = `[${timestamp}] ${message}`;
  console.log(line);  // Comment out this line to hide terminal output (logs are still saved to the file)
  try {
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch {
    // Ignore file write errors
  }
}

/**
 * Logs an error message to the console and appends it to the meroshare.log file.
 * @param {string} message - The error message to log.
 */
function logError(message: string) {
  const timestamp = new Date().toLocaleString('en-US', { timeZone: 'Asia/Kathmandu' });
  const line = `[${timestamp}] ❌ ${message}`;
  console.error(line);  // Comment out this line to hide terminal output (logs are still saved to the file)
  try {
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch {
    // Ignore file write errors
  }
}

// Notifications
/**
 * Send a push notification via ntfy.sh (https://ntfy.sh).
 * No account or API key needed - users just set NTFY_TOPIC in .env
 * and subscribe to the same topic on their phone/browser.
 *
 * @param {string} title - The title of the notification.
 * @param {string} message - The message body.
 * @param {string} tags - Tags for the notification, like emojis.
 */
async function notify(title: string, message: string, tags: string = '') {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return; // Notifications disabled - no topic configured

  const url = `https://ntfy.sh/${topic}`;
  const payload = message;

  return new Promise<void>((resolve) => {
    const req = https.request(url, {
      method: 'POST',
      headers: {
        'Title': title,
        'Tags': tags,
        'Content-Type': 'text/plain',
      },
    }, (res) => {
      res.resume(); // Drain response
      resolve();
    });

    req.on('error', (err) => {
      logError(`Notification failed: ${err.message}`);
      resolve(); // Doesn't crash the script if notification fails
    });

    req.setTimeout(10000, () => {
      req.destroy();
      resolve();
    });

    req.write(payload);
    req.end();
  });
}

// Configuration
interface AccountConfig {
  dp: string;           // Depository Participant ID (numeric, e.g. 17600)
  username: string;     // BOID / Demat number
  password: string;
  crn: string;          // CRN (Capital Registration Number)
  numShare: string;     // Number of shares (kitta) to apply
  pin: string;          // Transaction PIN
}

/**
 * Loads account configurations from environment variables.
 * @returns {AccountConfig[]} An array of account configurations.
 */
function loadAccounts(): AccountConfig[] {
  const accounts: AccountConfig[] = [];
  let index = 1;
  while (process.env[`DP_${index}`]) {
    const dp = process.env[`DP_${index}`] as string;
    const username = process.env[`USERNAME_${index}`] as string;
    const password = process.env[`PASSWORD_${index}`] as string;
    const crn = process.env[`CRN_${index}`] as string;
    const numShare = process.env[`SHARES_${index}`] as string;
    const pin = process.env[`TXN_PASSWORD_${index}`] as string;

    const missing: string[] = [];
    if (!dp) missing.push(`DP_${index}`);
    if (!username) missing.push(`USERNAME_${index}`);
    if (!password) missing.push(`PASSWORD_${index}`);
    if (!crn) missing.push(`CRN_${index}`);
    if (!numShare) missing.push(`SHARES_${index}`);
    if (!pin) missing.push(`TXN_PASSWORD_${index}`);

    if (missing.length > 0) {
      logError(`Account ${index}: Missing required variables: ${missing.join(', ')}. Skipping.`);
      index++;
      continue;
    }

    accounts.push({ dp, username, password, crn, numShare, pin });
    index++;
  }
  return accounts;
}

// Form Submission
/**
 * Fills and submits the IPO application form for a single account.
 * @param {Page} page - The Playwright page instance.
 * @param {AccountConfig} account - The account configuration to use.
 */
async function applyFormForAccount(page: Page, account: AccountConfig) {
  // Wait for the CRN field to be visible to ensure form is loaded
  await page.waitForSelector('#crnNumber', { state: 'visible', timeout: 10000 });
  await page.fill('#crnNumber', account.crn);

  // Select Bank (usually the first real option at index 1)
  await page.locator('#selectBank').selectOption({ index: 1 });

  // Wait for the account number dropdown to load options dynamically
  try {
    await page.waitForFunction(() => {
      const select = document.querySelector('#accountNumber') as HTMLSelectElement;
      return select && select.options.length > 1;
    }, { timeout: 5000 });
  } catch (e) {
    await page.waitForTimeout(1000);
  }

  // Select Account Number (usually the first real option at index 1)
  await page.locator('#accountNumber').selectOption({ index: 1 });

  // Fill Applied Shares (Kitta)
  await page.fill('#appliedKitta', account.numShare);

  // Check disclaimer checkbox
  await page.check('#disclaimer');

  // Submit the application form
  await page.getByRole('button', { name: 'Proceed' }).click();

  // Wait for Transaction PIN field to appear
  await page.waitForSelector('#transactionPIN', { state: 'visible', timeout: 10000 });
  await page.locator('#transactionPIN').fill(account.pin);

  // Click Apply
  await page.getByRole('button', { name: 'Apply' }).click();

  // Wait for confirmation or error notification
  const successToast = page
    .locator('.toast-success')
    .or(page.getByText('Share has been applied successfully'))
    .first();
  const errorToast = page.locator('.toast-error').first();

  try {
    await successToast.or(errorToast).first().waitFor({ state: 'visible', timeout: 15000 });
  } catch (err: any) {
    if (err?.name === 'TimeoutError') {
      throw new Error('Timeout waiting for application confirmation.');
    }
    throw new Error(`Error waiting for application confirmation: ${err?.message || String(err)}`);
  }

  if (await errorToast.isVisible()) {
    const errorText = await errorToast.textContent();
    const cleanError = errorText ? errorText.replace(/\s+/g, ' ').trim() : 'Unknown error';
    throw new Error(`Application failed: ${cleanError}`);
  }

  log(`✅ IPO applied successfully!`);
}

// IPO Applying Flow
/**
 * Navigates through MeroShare to apply for all open Ordinary Shares IPOs for a given account.
 * @param {Browser} browser - The Playwright browser instance.
 * @param {AccountConfig} account - The account configuration to use.
 * @returns {Promise<string[]>} An array of result messages for the applied IPOs.
 */
async function applyIpoForAccount(browser: Browser, account: AccountConfig): Promise<string[]> {
  const results: string[] = [];
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    // Navigate to login page
    await page.goto('https://meroshare.cdsc.com.np/#/login', { waitUntil: 'networkidle' });

    // Login
    await page.click('#selectBranch');
    await page.fill('.select2-search__field', account.dp);
    await page.waitForSelector('.select2-results__option', { state: 'visible', timeout: 5000 });
    await page.click('.select2-results__option');

    await page.fill('#username', account.username);
    await page.fill('#password', account.password);
    await page.click('.sign-in');

    // Wait for login redirection or error message
    try {
      await Promise.race([
        page.waitForURL('**/dashboard', { timeout: 15000 }),
        page.waitForURL('**/asba', { timeout: 15000 }),
        page.waitForSelector('.toast-error', { state: 'visible', timeout: 15000 })
      ]);
    } catch (e) {
      // Ignore race timeout, check actual state below
    }

    if (await page.locator('.toast-error').isVisible()) {
      const errorMsg = await page.locator('.toast-error').textContent();
      const cleanError = errorMsg ? errorMsg.replace(/\s+/g, ' ').trim() : 'Unknown error';
      throw new Error(`Login failed: ${cleanError}`);
    }

    const currentUrl = page.url();
    if (!currentUrl.includes('dashboard') && !currentUrl.includes('asba')) {
      throw new Error(`Login failed: did not reach dashboard (URL: ${currentUrl})`);
    }

    log(`Logged in successfully for account ${account.username}.`);

    // Navigate to My ASBA page
    await page.waitForLoadState('networkidle');
    await page.goto('https://meroshare.cdsc.com.np/#/asba', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle');

    // Wait for the ASBA page content to actually render
    try {
      await page.waitForSelector('.company-list', { state: 'visible', timeout: 15000 });
      log('Company list loaded.');
    } catch (e) {
      log(`No company listings appeared on ASBA page for DP ${account.dp}. Page may have no open IPOs.`);
    }

    const attemptedCards = new Set<string>();

    while (true) {
      // Find a card of type "Ordinary Shares" that has an "Apply" button (not "Edit")
      const candidateButtons = page.locator('.company-list')
        .filter({ hasText: /Ordinary Shares/i })
        .locator('.btn-issue')
        .filter({ hasText: /Apply/i });

      const count = await candidateButtons.count();
      let targetButton = null;
      let companyName = 'Unknown Company';

      for (let i = 0; i < count; i++) {
        const button = candidateButtons.nth(i);
        const visible = await button.isVisible().catch(() => false);
        if (!visible) continue;

        const targetCard = button.locator('xpath=ancestor::*[contains(@class,"company-list")]');
        let cardKey = `index-${i}`;
        let candidateName = 'Unknown Company';

        try {
          const textContent = await targetCard.textContent();
          if (textContent) {
            const lines = textContent.split('\n').map(l => l.trim()).filter(Boolean);
            if (lines.length > 0) {
              candidateName = lines[0];
              cardKey = lines.join(' | ');
            }
          }
        } catch (e) {
          // Fallback to index key
        }

        if (attemptedCards.has(cardKey)) {
          continue;
        }

        attemptedCards.add(cardKey);
        targetButton = button;
        companyName = candidateName;
        break;
      }

      if (!targetButton) {
        log(`No more unapplied Ordinary Shares IPOs for account ${account.username}.`);
        break;
      }

      log(`Applying for IPO: "${companyName}"...`);

      // Click the Apply button
      await targetButton.click();
      await page.waitForLoadState('networkidle');

      // Fill and submit the form
      try {
        await applyFormForAccount(page, account);
        results.push(`✅ ${companyName} - Applied successfully`);
      } catch (err: any) {
        const msg = err.message || String(err);
        logError(`Form submission error for "${companyName}": ${msg}`);
        results.push(`❌ ${companyName} - ${msg}`);
      }

      // Re-navigate to ASBA page for the next iteration
      await page.goto('https://meroshare.cdsc.com.np/#/asba', { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle');
      try {
        await page.waitForSelector('.company-list', { state: 'visible', timeout: 15000 });
      } catch (e) {
        // No more IPOs to show
      }
    }

    if (results.length === 0) {
      results.push('ℹ️ No open Ordinary Shares IPOs to apply.');
    }
  } catch (error: any) {
    const msg = error.message || String(error);
    logError(`Error processing account ${account.username} (DP ${account.dp}): ${msg}`);
    results.push(`❌ Error: ${msg}`);
  } finally {
    await context.close();
  }
  return results;
}

// Main Entry

(async () => {
  const accounts = loadAccounts();
  if (accounts.length === 0) {
    logError(
      'No account configurations found in .env file.\n' +
      '  → Make sure you have DP_1, USERNAME_1, PASSWORD_1, CRN_1, SHARES_1, TXN_PASSWORD_1 defined.\n' +
      '  → See .env.example for the format.'
    );
    process.exit(1);
  }

  log(`Found ${accounts.length} account(s). Starting automation...`);

  if (process.env.NTFY_TOPIC) {
    log(`Notifications enabled → ntfy.sh/${process.env.NTFY_TOPIC}`);
  } else {
    log('Notifications disabled. Set NTFY_TOPIC in .env to enable push notifications.');
  }

  const isHeadless = process.env.HEADLESS !== 'false';
  const browser = await chromium.launch({ headless: isHeadless });

  const summaryLines: string[] = [];
  let hasErrors = false;

  for (const account of accounts) {
    log(`\nProcessing account: ${account.username} (DP: ${account.dp})`);
    const results = await applyIpoForAccount(browser, account);

    summaryLines.push(`Account ${account.username} (DP ${account.dp}):`);
    for (const r of results) {
      summaryLines.push(`  ${r}`);
      if (r.startsWith('❌')) hasErrors = true;
    }

    await new Promise(r => setTimeout(r, 3000));
  }

  await browser.close();

  // Summary
  const summary = summaryLines.join('\n');
  log(`\nSummary\n${summary}`);

  // Send notification with full summary
  if (hasErrors) {
    await notify(
      'MeroShare - Issues Found',
      summary,
      'warning'
    );
  } else {
    await notify(
      'MeroShare - Automation complete',
      summary,
      'white_check_mark'
    );
  }

  log('Script execution completed.');
  process.exit(hasErrors ? 1 : 0);
})();
