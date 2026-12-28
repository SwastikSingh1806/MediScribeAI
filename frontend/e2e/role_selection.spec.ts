import { test, expect } from '@playwright/test';

test.describe('Role Selection Page (/login)', () => {
  test('renders three interactive portal cards and routes cleanly', async ({ page }) => {
    // Unauthenticated protected dashboard redirects
    await page.goto('/doctor/dashboard');
    await expect(page).toHaveURL(/\/doctor\/login$/);
    await page.goto('/admin/dashboard');
    await expect(page).toHaveURL(/\/admin\/login$/);
    await page.goto('/patient/dashboard');
    await expect(page).toHaveURL(/\/patient\/login$/);

    // Direct /patient/register route opens patient registration form
    await page.goto('/patient/register');
    await expect(page.getByRole('heading', { name: 'Create Patient Account' })).toBeVisible();

    // Sign out / back to /login and verify role-selection cards
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');

    // Brand heading
    await expect(page.getByRole('heading', { name: 'MediScribe AI' })).toBeVisible();

    // Doctor Portal Card
    await expect(page.getByRole('heading', { name: 'Doctor Portal' })).toBeVisible();
    await expect(
      page.getByText('Manage consultations, generate AI clinical notes, review prescriptions, and access patient records.')
    ).toBeVisible();
    const doctorLink = page.getByRole('link', { name: /Doctor Login/i });
    await expect(doctorLink).toHaveAttribute('href', '/doctor/login');

    // Patient Portal Card
    await expect(page.getByRole('heading', { name: 'Patient Portal' })).toBeVisible();
    await expect(
      page.getByText('Access medical records, prescriptions, consultation history, and appointments.')
    ).toBeVisible();
    const patientLink = page.getByRole('link', { name: /Patient Login/i });
    await expect(patientLink).toHaveAttribute('href', '/patient/login');

    // Administrator Portal Card
    await expect(page.getByRole('heading', { name: 'Administrator Portal' })).toBeVisible();
    await expect(
      page.getByText('Manage doctors, patients, users, system settings, and platform analytics.')
    ).toBeVisible();
    const adminLink = page.getByRole('link', { name: /Administrator Login/i });
    await expect(adminLink).toHaveAttribute('href', '/admin/login');

    // No horizontal overflow on desktop
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(desktopOverflow).toBe(false);

    // Navigate to Doctor Login
    await doctorLink.click();
    await expect(page).toHaveURL(/\/doctor\/login$/);
    await expect(page.getByText('Doctor Authentication')).toBeVisible();
    await expect(page.getByLabel('Show password')).toBeVisible();
    await expect(page.getByText('Remember me')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Forgot password?' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Request Doctor Account' })).toBeVisible();

    // Back to /login
    await page.getByRole('link', { name: /Back to Portal Selection/i }).click();
    await expect(page).toHaveURL(/\/login$/);

    // Navigate to Patient Login
    await page.getByRole('link', { name: /Patient Login/i }).click();
    await expect(page).toHaveURL(/\/patient\/login$/);
    await expect(page.getByText('Patient Sign In')).toBeVisible();
    await expect(page.getByLabel('Show password')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create patient account' })).toBeVisible();

    // Back to /login
    await page.getByRole('link', { name: /Back to Portal Selection/i }).click();
    await expect(page).toHaveURL(/\/login$/);

    // Navigate to Administrator Login
    await page.getByRole('link', { name: /Administrator Login/i }).click();
    await expect(page).toHaveURL(/\/admin\/login$/);
    await expect(page.getByText('Administrator Authentication')).toBeVisible();
    await expect(page.getByLabel('Show password')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Forgot password?' })).toBeVisible();

    // Verify admin fields are NOT pre-filled/hardcoded, then log in using test fixture credentials
    const adminEmailInput = page.locator('input[type="text"]');
    const adminPasswordInput = page.locator('input[type="password"]');
    await expect(adminEmailInput).toHaveValue('');
    await expect(adminPasswordInput).toHaveValue('');
    await adminEmailInput.fill(process.env.TEST_ADMIN_EMAIL || 'admin@mediscribe.local');
    await adminPasswordInput.fill(process.env.TEST_ADMIN_PASSWORD || 'Admin123!');
    await page.getByRole('button', { name: /Secure Admin Login/i }).click();
    await expect(page).toHaveURL(/\/admin\/dashboard$/);
    await expect(page.getByText('Administrator Governance Console')).toBeVisible();
    await expect(page.getByText('Total Registered Patients')).toBeVisible();
    await expect(page.getByText('Total Registered Doctors')).toBeVisible();

    // Admin trying to visit /doctor/dashboard or /login is redirected back to /admin/dashboard
    await page.goto('/doctor/dashboard');
    await expect(page).toHaveURL(/\/admin\/dashboard$/);
    await page.goto('/login');
    await expect(page).toHaveURL(/\/admin\/dashboard$/);

    // Sign out back to /login and verify mobile responsive layout
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('heading', { name: 'Doctor Portal' })).toBeVisible();
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(mobileOverflow).toBe(false);
  });
});
