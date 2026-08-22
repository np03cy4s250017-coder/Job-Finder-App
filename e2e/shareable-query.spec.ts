import { expect, test } from '@playwright/test'

test('restores a ranked filtered view from its URL', async ({ browser, page }) => {
  await page.goto('/jobs')
  await expect(page.getByRole('heading', { name: 'Open roles' })).toBeVisible()

  await page.getByLabel('Search by role, skill, company, or location').fill('GraphQL')
  await page.getByRole('button', { name: 'Search jobs' }).click()
  await page.getByLabel('Experience level').selectOption('Senior')
  await page.getByLabel('Fully remote only').check()
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page).toHaveURL(/level=Senior.*remoteOnly=1/)
  await expect(page.locator('.results-toolbar__count').getByRole('status')).toContainText('1 result')
  await expect(page.getByRole('link', { name: 'Senior React Engineer' })).toBeVisible()

  const sharedUrl = page.url()
  expect(sharedUrl).toContain('q=GraphQL')
  expect(sharedUrl).toContain('level=Senior')
  expect(sharedUrl).toContain('remoteOnly=1')

  const freshContext = await browser.newContext()
  const freshPage = await freshContext.newPage()
  await freshPage.goto(sharedUrl)
  await expect(freshPage.getByLabel('Search by role, skill, company, or location')).toHaveValue('GraphQL')
  await expect(freshPage.getByLabel('Experience level')).toHaveValue('Senior')
  await expect(freshPage.getByLabel('Fully remote only')).toBeChecked()
  await expect(freshPage.getByRole('link', { name: 'Senior React Engineer' })).toBeVisible()

  await freshPage.getByRole('link', { name: 'Senior React Engineer' }).click()
  await expect(freshPage).toHaveURL(/\/jobs\/senior-react-engineer-everest-systems\?from=/)
  await freshPage.reload()
  await expect(freshPage.getByRole('heading', { name: 'Senior React Engineer' })).toBeVisible()
  await freshPage.getByRole('link', { name: 'Back to jobs' }).click()
  await expect(freshPage.getByLabel('Search by role, skill, company, or location')).toHaveValue('GraphQL')
  await freshContext.close()
})
