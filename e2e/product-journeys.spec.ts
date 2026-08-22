import { expect, test } from '@playwright/test'

async function signIn(
  page: import('@playwright/test').Page,
  email: string,
  password: string,
  destination = '/jobs',
) {
  await page.goto('/sign-in')
  await page.getByLabel('Email address').fill(email)
  await page.locator('input[name="password"]').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(new RegExp(`${destination.replace('/', '\\/')}$`))
}

async function signOut(page: import('@playwright/test').Page) {
  await page.getByRole('link', { name: 'Sign out' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/jobs$/)
}

test('candidate and employer complete the core hiring journey', async ({ page }) => {
  await signIn(page, 'candidate@devjobs.local', 'Candidate!2026')

  await page.getByRole('button', { name: 'Save Senior React Engineer' }).click()
  await page.getByRole('link', { name: 'Saved' }).click()
  await expect(
    page.getByRole('link', { name: 'Senior React Engineer', exact: true }),
  ).toBeVisible()

  await page.getByRole('link', { name: 'Senior React Engineer' }).click()
  await page.locator('.apply-panel').getByRole('link', { name: 'Apply now' }).click()
  await page.getByLabel('Resume or portfolio URL Optional').fill('https://example.com/aarav-resume')
  await page.getByLabel('Cover letter').fill(
    'I have led accessible React product work and would bring that experience to this team.',
  )
  await page.getByLabel(/I confirm that this application is accurate/).check()
  await page.getByRole('button', { name: 'Submit application' }).click()

  await expect(page.getByText('Your application was submitted successfully.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Application timeline' })).toBeVisible()
  await expect(page.getByText('Submitted', { exact: true }).first()).toBeVisible()
  await signOut(page)

  await signIn(page, 'employer@devjobs.local', 'Employer!2026', '/employer')
  await expect(page.getByRole('heading', { name: 'Everest Systems' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Aarav Shrestha' })).toBeVisible()

  await page.getByRole('link', { name: 'View all jobs' }).click()
  await expect(page.getByRole('heading', { name: 'All jobs' })).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Senior React Engineer', exact: true }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Employer', exact: true }).click()

  await page.getByRole('link', { name: 'Open pipeline' }).click()
  await expect(page.getByRole('heading', { name: 'Applicant pipeline' })).toBeVisible()
  await expect(page.getByText('candidate@devjobs.local')).toBeVisible()
  await page.getByRole('link', { name: 'Employer', exact: true }).click()

  await page.getByLabel('Status for Aarav Shrestha').selectOption('reviewing')
  await expect(page.getByText('Applicant status updated.')).toBeVisible()

  await page.getByRole('link', { name: 'Post a job' }).click()
  await page.getByLabel('Job title').fill('Platform Reliability Engineer')
  await page.getByLabel('Short summary').fill('Own reliability improvements for a growing developer platform.')
  await page.getByLabel('About the opportunity').fill(
    'Lead practical reliability work across services, delivery pipelines, observability, and incident response for a production developer platform.',
  )
  await page.getByRole('textbox', { name: 'Responsibilities', exact: true }).fill('Improve service reliability\nLead incident reviews')
  await page.getByRole('textbox', { name: 'Requirements', exact: true }).fill('Production infrastructure experience\nClear written communication')
  await page.getByRole('textbox', { name: 'Benefits', exact: true }).fill('Remote-friendly work\nLearning budget')
  await page.getByRole('textbox', { name: 'Location', exact: true }).fill('Lalitpur, Nepal')
  await page.getByRole('spinbutton', { name: 'Minimum monthly salary (NPR)', exact: true }).fill('180000')
  await page.getByRole('spinbutton', { name: 'Maximum monthly salary (NPR)', exact: true }).fill('240000')
  await page.getByRole('textbox', { name: 'Skills', exact: true }).fill('Kubernetes, Go, PostgreSQL')
  await page.getByRole('button', { name: 'Publish job' }).click()

  await expect(page.getByRole('heading', { name: 'Platform Reliability Engineer' })).toBeVisible()
  await expect(page.getByText('Published', { exact: true })).toBeVisible()
  await signOut(page)

  await page.getByLabel('Search by role, skill, company, or location').fill('Platform Reliability Engineer')
  await page.getByRole('button', { name: 'Search jobs' }).click()
  await expect(page.getByRole('link', { name: 'Platform Reliability Engineer' })).toBeVisible()
})
