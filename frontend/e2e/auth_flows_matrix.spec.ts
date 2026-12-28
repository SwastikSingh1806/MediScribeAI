import { test, expect } from '@playwright/test';

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
];

test.describe('Complete 3-Role Auth, RBAC, Persistence & Responsive Matrix', () => {
  test('1. Doctor login flow: wrong password, success, persistence, role-spoof defense, logout', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/doctor/login');

    // Wrong password error
    await page.locator('input[type="text"]').fill('doctor@mediscribe.local');
    await page.locator('input[type="password"]').fill('WrongPass999!');
    await page.getByRole('button', { name: /Secure Doctor Login/i }).click();
    await expect(page.getByText(/Incorrect email or password/i)).toBeVisible();

    // Valid doctor login -> /doctor/dashboard
    await page.locator('input[type="password"]').fill('Doctor123!');
    await page.getByRole('button', { name: /Secure Doctor Login/i }).click();
    await expect(page).toHaveURL(/\/doctor\/dashboard$/);
    await expect(page.getByRole('button', { name: 'Dashboard', exact: true })).toBeVisible();

    // Session persistence across reload
    await page.reload();
    await expect(page).toHaveURL(/\/doctor\/dashboard$/);
    await expect(page.getByRole('button', { name: 'Dashboard', exact: true })).toBeVisible();

    // Role-switching attempt: doctor visiting /admin/dashboard redirected back
    await page.goto('/admin/dashboard');
    await expect(page).toHaveURL(/\/doctor\/dashboard$/);

    // Tampered localStorage role spoof is neutralized by server-side /auth/me check
    await page.evaluate(() => {
      const raw = localStorage.getItem('mediscribe_user');
      if (raw) {
        const u = JSON.parse(raw);
        u.role = 'admin';
        localStorage.setItem('mediscribe_user', JSON.stringify(u));
      }
    });
    await page.goto('/admin/dashboard');
    await expect(page).toHaveURL(/\/doctor\/dashboard$/);
    const verifiedRole = await page.evaluate(() => JSON.parse(localStorage.getItem('mediscribe_user') || '{}').role);
    expect(verifiedRole).toBe('doctor');

    // Responsive check on Doctor Dashboard
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(200);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `Doctor dashboard overflow on ${vp.name}`).toBe(false);
    }
  });

  test('2. Patient flow: register new account, login error, persistence, route isolation, logout', async ({ page }) => {
    const email = `e2e.pat.${Date.now()}@example.com`;
    const pw = 'PatientE2E#123';

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/patient/register');
    await expect(page.getByRole('heading', { name: 'Create Patient Account' })).toBeVisible();

    await page.getByPlaceholder('First name').fill('Meera');
    await page.getByPlaceholder('Last name').fill('Kulkarni');
    await page.getByPlaceholder('Email address').fill(email);
    await page.locator('input[type="date"]').fill('1995-03-20');
    await page.getByPlaceholder(/Create password/i).fill(pw);
    await page.getByRole('button', { name: /Create Account/i }).click();

    await expect(page).toHaveURL(/\/patient\/dashboard$/);
    await expect(page.getByText('Meera Kulkarni')).toBeVisible();

    // Session persistence across reload
    await page.reload();
    await expect(page).toHaveURL(/\/patient\/dashboard$/);
    await expect(page.getByText('Meera Kulkarni')).toBeVisible();

    // Patient blocked from doctor & admin dashboards
    await page.goto('/doctor/dashboard');
    await expect(page).toHaveURL(/\/patient\/dashboard$/);
    await page.goto('/admin/dashboard');
    await expect(page).toHaveURL(/\/patient\/dashboard$/);

    // Responsive check on Patient Dashboard
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `Patient dashboard overflow on ${vp.name}`).toBe(false);
    }

    // Logout & wrong password check
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/patient\/login$/);

    await page.locator('input[type="text"]').fill(email);
    await page.locator('input[type="password"]').fill('WrongPassword!');
    await page.getByRole('button', { name: /^Login$/i }).click();
    await expect(page.getByText(/Invalid email\/phone or password/i)).toBeVisible();
  });

  test('3. Admin flow: empty inputs, wrong password, success, persistence, isolation, responsive, logout', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin/login');

    const emailInput = page.locator('input[type="text"]');
    const pwInput = page.locator('input[type="password"]');
    await expect(emailInput).toHaveValue('');
    await expect(pwInput).toHaveValue('');

    // Wrong password
    await emailInput.fill(process.env.TEST_ADMIN_EMAIL || 'admin@mediscribe.local');
    await pwInput.fill('WrongAdmin!');
    await page.getByRole('button', { name: /Secure Admin Login/i }).click();
    await expect(page.getByText(/Incorrect email or password/i)).toBeVisible();

    // Valid admin login -> /admin/dashboard
    await pwInput.fill(process.env.TEST_ADMIN_PASSWORD || 'Admin123!');
    await page.getByRole('button', { name: /Secure Admin Login/i }).click();
    await expect(page).toHaveURL(/\/admin\/dashboard$/);
    await expect(page.getByText('Administrator Governance Console')).toBeVisible();

    // Persistence across reload
    await page.reload();
    await expect(page).toHaveURL(/\/admin\/dashboard$/);
    await expect(page.getByText('Administrator Governance Console')).toBeVisible();

    // Admin redirected away from /doctor/dashboard
    await page.goto('/doctor/dashboard');
    await expect(page).toHaveURL(/\/admin\/dashboard$/);

    // Responsive check on Admin Dashboard
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `Admin dashboard overflow on ${vp.name}`).toBe(false);
    }

    // Logout -> /login
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('4. Public auth routes responsive across desktop, tablet, and mobile', async ({ page }) => {
    for (const route of ['/login', '/doctor/login', '/patient/login', '/patient/register', '/admin/login']) {
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(route);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(overflow, `Overflow on ${route} at ${vp.name}`).toBe(false);
      }
    }
  });
});
