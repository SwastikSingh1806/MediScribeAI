import { test, expect } from '@playwright/test';

test.describe('MediScribe AI Clinical End-to-End Workflow', () => {
  test('Complete doctor consultation flow: login, dashboard, consultation room, consent & AI safety verification', async ({ page }) => {
    // 1. Visit Login Page
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'MediScribe AI' })).toBeVisible();
    await expect(page.getByText('Provider Authentication')).toBeVisible();

    // 2. Doctor Login
    await page.fill('input[type="text"]', 'doctor@mediscribe.local');
    await page.fill('input[type="password"]', 'Doctor123!');
    await page.click('button[type="submit"]');

    // 3. Verify Dashboard Loaded
    await expect(page.getByText('Avg Consultation Time')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/AI Weakness & Clinician Edit Velocity Analytics/i)).toBeVisible();

    // 4. Navigate to Consultation Room
    await page.getByRole('button', { name: 'Consultations', exact: true }).click();
    await expect(page.getByText('Clinical Consultation Room')).toBeVisible();


    // 5. Verify Consent & Ambient Recording Controls
    await expect(page.getByText(/Patient Consent/i)).toBeVisible();
    await expect(page.getByText(/Structured Note/i)).toBeVisible();

    // 6. Navigate to AI Analytics Page
    await page.getByRole('button', { name: 'Analytics (ML)' }).click();
    await expect(page.getByText('Speech Transcription WER')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('BCA Academic Defense Verification')).toBeVisible();

    // 7. Navigate to Lab OCR Page
    await page.getByRole('button', { name: 'Documents (DIP & OCR)' }).click();
    await expect(page.getByText(/Digital Image Processing/i)).toBeVisible();


  });
});
