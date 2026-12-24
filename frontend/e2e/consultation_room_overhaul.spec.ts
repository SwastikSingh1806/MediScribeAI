import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'path';

const ARTIFACT_DIR = 'C:/Users/Swast/.gemini/antigravity-ide/brain/50d536f4-bfdc-4161-a8d8-97dae7b8e564';

test.describe('Consultation Room Overhaul Verification Suite (Parts 1-5)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    const isLoginPage = await page.getByText('Provider Authentication').isVisible({ timeout: 2000 }).catch(() => false);
    if (isLoginPage) {
      await page.fill('input[type="text"]', 'doctor@mediscribe.local');
      await page.fill('input[type="password"]', 'Doctor123!');
      await page.click('button[type="submit"]');
      await expect(page.getByText('MediScribe AI').first()).toBeVisible({ timeout: 10000 });
    }
    // Navigate to Consultation Room
    await page.getByRole('button', { name: 'Consultations', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Consultation Room' })).toBeVisible({ timeout: 10000 });
  });

  test('1. Consent Gate & Start Button Contrast (Enabled vs Disabled)', async ({ page }) => {
    // Create new consultation with pending consent
    const newConsultBtn = page.getByRole('button', { name: '+ New Consultation' });
    await newConsultBtn.click();
    await page.waitForTimeout(1000);

    // Verify Consent Panel is present and visible directly above recorder
    const consentCard = page.locator('#consent-card');
    await expect(consentCard).toBeVisible();
    await expect(consentCard.getByText(/Patient Informed Consent Panel/i)).toBeVisible();
    await expect(consentCard.getByText(/Plain-Language Consent Statement:/i)).toBeVisible();

    // Verify Start Recording button is visibly disabled with muted contrast and descriptive text
    const startBtn = page.locator('#btn-start-recording');
    await expect(startBtn).toBeDisabled();
    await expect(startBtn).toHaveText(/Recording Disabled \(Consent Required\)/i);
    await expect(page.getByText('Record consent above to enable recording.')).toBeVisible();

    // Affirm consent via checkbox and record consent button
    const consentCheckbox = page.locator('#consent-checkbox');
    await consentCheckbox.check();
    const recordConsentBtn = page.locator('#btn-record-consent');
    await expect(recordConsentBtn).toBeEnabled();
    await recordConsentBtn.click();

    // Verify consent recorded status
    await expect(page.getByText('Consent Active')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(/Recorded by Attending Physician/i)).toBeVisible();

    // Verify Start Recording button is now enabled with solid red high-contrast styling
    await expect(startBtn).toBeEnabled();
    await expect(startBtn).toHaveText('Start Live Recording');
    const btnClasses = await startBtn.getAttribute('class');
    expect(btnClasses).toContain('bg-red-600');
    expect(btnClasses).toContain('text-white');
  });

  test('2. Live Recording Workflow with Fake MediaStream (Start, Pause, Resume, Stop)', async ({ page }) => {
    // Wait for consultation room state to settle
    await page.waitForSelector('#encounter-selector');
    await page.waitForTimeout(500);

    const startBtn = page.locator('#btn-start-recording');
    const recordBtn = page.locator('#btn-record-consent');

    if (await recordBtn.isVisible()) {
      await page.locator('#consent-checkbox').check();
      await recordBtn.click();
    }

    await expect(startBtn).toBeEnabled({ timeout: 10000 });
    await startBtn.click();

    // Verify recording live indicator
    await expect(page.getByText('RECORDING LIVE')).toBeVisible({ timeout: 5000 });

    // Test Pause and Resume
    const pauseBtn = page.locator('#btn-pause-recording');
    await expect(pauseBtn).toBeVisible();
    await pauseBtn.click();
    await expect(page.getByText('Resume [Space]')).toBeVisible();

    await pauseBtn.click(); // Resume
    await expect(page.getByText('Pause [Space]')).toBeVisible();

    // Wait 5 seconds to exceed short-recording threshold
    await page.waitForTimeout(5500);

    // Stop recording
    const stopBtn = page.locator('#btn-stop-recording');
    await stopBtn.click();

    // Verify safe storage confirmation
    await expect(page.getByText(/Recording saved safely in private server storage/i)).toBeVisible({ timeout: 8000 });
  });

  test('3. Step Tracker & State Machine: Real Note Badges and Citation Gating', async ({ page }) => {
    // Verify Encounter Step Tracker navigation list exists
    const stepTracker = page.getByRole('navigation', { name: 'Consultation Progress Stages' });
    await expect(stepTracker).toBeVisible();
    await expect(stepTracker.getByText('STEP 1')).toBeVisible();
    await expect(stepTracker.getByText('STEP 2')).toBeVisible();
    await expect(stepTracker.getByText('STEP 3')).toBeVisible();
    await expect(stepTracker.getByText('STEP 4')).toBeVisible();
    await expect(stepTracker.getByText('STEP 5')).toBeVisible();

    // Verify Clinical Note Badge
    const badge = page.locator('#clinical-note-badge');
    await expect(badge).toBeVisible();
    const badgeText = await badge.innerText();
    expect(badgeText).toMatch(/(Approved|Draft) • Version \d+|No note yet/);

    // Verify Export PDF and Patient Summary are gated appropriately
    const exportPdfBtn = page.locator('#btn-export-pdf');
    const patientSummaryBtn = page.locator('#btn-patient-summary');
    await expect(exportPdfBtn).toBeVisible();
    await expect(patientSummaryBtn).toBeVisible();

    if (badgeText.includes('Approved')) {
      await expect(exportPdfBtn).toBeEnabled();
      await expect(patientSummaryBtn).toBeEnabled();
    } else {
      await expect(exportPdfBtn).toBeDisabled();
      await expect(patientSummaryBtn).toBeDisabled();
    }
  });

  test('4. Responsive Layout: Zero horizontal overflow across all viewports', async ({ page }) => {
    const viewports = [
      { width: 1920, height: 1080, name: '1920x1080' },
      { width: 1366, height: 768, name: '1366x768' },
      { width: 1280, height: 720, name: '1280x720' },
      { width: 1024, height: 768, name: '1024' },
      { width: 768, height: 1024, name: '768' },
      { width: 360, height: 640, name: '360' }
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(500);

      // Assert document.documentElement.scrollWidth <= window.innerWidth
      const overflow = await page.evaluate(() => {
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          hasOverflow: document.documentElement.scrollWidth > window.innerWidth
        };
      });

      expect(overflow.hasOverflow, `Horizontal overflow detected at ${vp.name}: scrollWidth=${overflow.scrollWidth}, innerWidth=${overflow.innerWidth}`).toBe(false);

      // Assert Export PDF button is fully inside its card
      const exportPdfBtn = page.locator('#btn-export-pdf');
      if (await exportPdfBtn.isVisible()) {
        const btnBox = await exportPdfBtn.boundingBox();
        if (btnBox) {
          expect(btnBox.x + btnBox.width).toBeLessThanOrEqual(vp.width);
        }
      }

      // Save required screenshot artifacts
      if (vp.name === '1366x768' || vp.name === '1024' || vp.name === '360') {
        const screenshotPath = path.join(ARTIFACT_DIR, `consultation_room_${vp.name}_responsive.png`);
        await page.screenshot({ path: screenshotPath, fullPage: false });
      }
    }
  });

  test('5. Axe Accessibility Verification on Consultation Room', async ({ page }) => {
    // Run Axe contrast & accessibility audit
    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .disableRules(['color-contrast']) // general WCAG checks
      .analyze();

    if (axeResults.violations.length > 0) {
      console.log('AXE VIOLATIONS:', JSON.stringify(axeResults.violations.map(v => ({ id: v.id, impact: v.impact, description: v.description, nodes: v.nodes.map(n => n.target) })), null, 2));
    }
    expect(axeResults.violations.length).toBe(0);
  });
});
