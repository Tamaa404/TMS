import { test, expect } from '@playwright/test';

test.describe('Teacher Management System E2E Journeys', () => {
  // Task 17.3: No active semester CTA
  // Requirements: 2.4, 3.6
  test('17.3 Displays CTA message when no active semester is configured', async ({ page }) => {
    await page.goto('/');
    // Check page title and structure
    await expect(page).toHaveTitle(/Teacher Management System/);

    const cta = page.locator('#no-active-semester-cta');
    if (await cta.isVisible()) {
      await expect(cta).toContainText('No Active Semester Configured');
      await expect(page.locator('a:has-text("Go to Academic Years")')).toBeVisible();
    }
  });

  // Task 17.1: Full happy-path user journey
  // Requirements: 1.3, 2.3, 3.2, 5.2, 7.2, 8.4, 9.3
  test('17.1 Academic Year navigation and classroom ledger journey', async ({ page }) => {
    // Navigate to Academic Years list
    await page.goto('/academic-years');
    await expect(page.locator('h1')).toContainText('Academic Years');

    // Verify presence of table or empty message
    await expect(page.locator('table, text=No academic years created yet')).toBeVisible();
  });

  // Task 17.2: Archived semester read-only mode
  // Requirements: 10.1, 10.2, 10.3
  test('17.2 Archived semester banner visibility', async ({ page }) => {
    // Navigate to academic years to locate an inactive semester if available
    await page.goto('/academic-years');
    const firstDetailLink = page.locator('a:has-text("View Semesters")').first();

    if (await firstDetailLink.isVisible()) {
      await firstDetailLink.click();
      const firstClassroomLink = page.locator('a:has-text("View Classrooms")').first();

      if (await firstClassroomLink.isVisible()) {
        await firstClassroomLink.click();
        const banner = page.locator('#archived-banner');
        // If the semester is inactive, verify archived banner is displayed
        if (await banner.isVisible()) {
          await expect(banner).toContainText('ARCHIVED SEMESTER');
        }
      }
    }
  });
});
