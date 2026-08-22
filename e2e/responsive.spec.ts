import { expect, test } from '@playwright/test'

const widths = [375, 768, 1024, 1440] as const

for (const width of widths) {
  test(`job search fits a ${width}px viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/jobs')
    await expect(page.getByRole('heading', { name: 'Open roles' })).toBeVisible()
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width)

    await page.getByRole('link', { name: 'Senior React Engineer' }).click()
    await expect(page.getByRole('heading', { name: 'Senior React Engineer' })).toBeVisible()
    const overflows = await page.evaluate(() =>
      document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflows).toBe(false)
  })
}
