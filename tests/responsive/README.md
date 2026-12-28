# Responsive viewport checks

This suite is isolated from the ESA CELL application runtime. It does not change application routes, database behavior, authentication, or business logic.

## One-time local setup

```powershell
npm install
npx playwright install chromium webkit
```

## Run against localhost

```powershell
npm run test:responsive
```

The Playwright web server starts the local Next.js development server on `127.0.0.1:3000`, or reuses an existing local server.

## Test additional authenticated routes

By default, only `/login` is checked. To test protected pages, first export a Playwright storage-state file from a test account, then run:

```powershell
$env:PLAYWRIGHT_STORAGE_STATE = ".\playwright/.auth\test-user.json"
$env:PLAYWRIGHT_PATHS = "/,/stock-input,/stock-balance,/stock-opname,/sales,/accounting"
npm run test:responsive
```

Set `PLAYWRIGHT_PATHS` to the actual routes available in the checked-out branch. The test does not create or modify application data.

## Results

- HTML report: `playwright-report/`
- Screenshots and failure artifacts: `test-results/responsive/`

The viewport matrix covers small/standard/large Android-sized screens, iPhone-sized WebKit viewports, iPad/tablet portrait and landscape, and desktop. Emulation is not a substitute for a final check on physical Android and iOS devices.
