import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const routes = ['/jobs', '/jobs/senior-react-engineer-everest-systems', '/sign-in', '/register', '/privacy'] as const

for (const path of routes) {
  test(`${path} has no automated WCAG A or AA violations`, async ({ page }) => {
    await page.goto(path)
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze()

    expect(results.violations).toEqual([])
  })
}
