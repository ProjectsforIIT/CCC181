import { expect } from '@playwright/test'

export async function verifyWorkflow({ browser, appOrigin, signIn, accounts, setPhase }) {
  async function workspace(account) {
    const page = await browser.newPage()
    await page.goto(appOrigin)
    await signIn(page, account)
    return page
  }
  const { manager, worker, outsider, contributor } = accounts
  const title = 'Sprint 5 <em>email</em>'
  const brandName = 'Sprint 5 <em>brand</em>'
  const flowName = 'Sprint 5 <em>flow</em>'
  const brief = 'Synthetic <strong>launch</strong> & quoted text.'
  setPhase('strategist creates brand flow and brief')
  const strategist = await workspace(manager)
  await strategist.getByRole('link', { name: 'Brands', exact: true }).click()
  await strategist.getByLabel('Name', { exact: true }).fill(brandName)
  await strategist.getByRole('button', { name: 'Create brand' }).click()
  await expect(strategist.getByRole('heading', { name: brandName, exact: true })).toBeVisible()
  const flow = strategist.locator('form').filter({ has: strategist.getByRole('heading', { name: 'Create flow' }) })
  await flow.getByLabel('Name', { exact: true }).fill(flowName)
  await flow.getByRole('button', { name: 'Create flow' }).click()
  await expect(strategist.getByRole('heading', { name: flowName, exact: true })).toBeVisible()
  await strategist.getByRole('button', { name: 'Create draft' }).click()
  await strategist.getByLabel('Title (optional)').fill(title)
  await strategist.getByLabel('Brief (optional)').fill(brief)
  await strategist.getByLabel('Deadline (optional, local time)').fill('2030-01-02T10:00')
  await strategist.getByRole('button', { name: 'Save draft' }).click()
  await expect(strategist.getByRole('heading', { name: title, exact: true })).toBeVisible()
  const emailUrl = strategist.url()

  setPhase('strategist assigns distinct per email duties')
  for (const [duty, account] of [
    ['copywriter', contributor], ['designer', contributor], ['design_approver', outsider], ['builder', worker],
  ]) {
    await strategist.reload()
    await strategist.getByRole('combobox', { name: 'Duty', exact: true }).selectOption(duty)
    await strategist.getByRole('combobox', { name: 'Staff member' }).selectOption(account.id)
    await strategist.getByRole('button', { name: 'Assign staff' }).click()
    await expect(strategist.getByText('Assignment saved.', { exact: true })).toBeVisible()
  }

  const copyAndDesign = await workspace(contributor)
  setPhase('two assigned duties do not confer administration access')
  await copyAndDesign.goto(appOrigin + '/admin/users')
  await expect(copyAndDesign.getByRole('heading', { name: 'Access denied' })).toBeVisible()
  await copyAndDesign.goto(emailUrl)
  await expect(copyAndDesign.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await expect(copyAndDesign.locator('em').filter({ hasText: 'email' })).toHaveCount(0)
  const approver = await workspace(outsider)
  const builder = await workspace(worker)
  setPhase('assigned email appears in real scoped search')
  const search = builder.getByRole('region', { name: 'Search work' })
  await search.getByLabel('Search term').fill(title)
  await search.getByRole('button', { name: 'Search', exact: true }).click()
  await search.getByRole('link', { name: title, exact: true }).click()
  await expect(builder.getByText(brief, { exact: true })).toBeVisible()
  await expect(builder.locator('strong').filter({ hasText: 'launch' })).toHaveCount(0)

  async function action(page, name, { evidence, confirm, result = 'Workflow action recorded.' } = {}) {
    setPhase(name)
    await page.goto(emailUrl)
    const workflow = page.getByRole('region', { name: 'Workflow' })
    await workflow.getByRole('button', { name, exact: true }).click()
    if (evidence) await workflow.getByRole('textbox').fill(evidence)
    if (confirm) await workflow.getByLabel(confirm, { exact: true }).check()
    await workflow.getByRole('button', { name: 'Confirm: ' + name, exact: true }).click()
    await expect(workflow.getByText(result, { exact: true })).toBeVisible()
  }

  await action(strategist, 'Start copywriting')
  await action(copyAndDesign, 'Submit copy', { evidence: 'First announcement draft.' })
  await action(strategist, 'Request copy revision', { evidence: 'Shorten the announcement.' })
  await action(copyAndDesign, 'Submit copy', { evidence: 'Revised announcement.' })
  await action(strategist, 'Approve copy')
  await action(copyAndDesign, 'Submit design', { evidence: 'https://design.example.test/initial' })
  await action(approver, 'Request design revision', { evidence: 'Adjust heading spacing.' })
  await action(copyAndDesign, 'Submit design', { evidence: 'https://design.example.test/reviewed' })
  await action(approver, 'Approve design')
  await action(strategist, 'Record client pending', { evidence: 'Awaiting client confirmation.' })
  await action(strategist, 'Record client revision', { evidence: 'Use the revised header.' })
  await action(copyAndDesign, 'Submit design', { evidence: 'https://design.example.test/final' })
  await action(approver, 'Approve design')
  await action(strategist, 'Record client approval')
  await action(builder, 'Record build complete', { evidence: 'Synthetic build completed.' })
  await action(strategist, 'Request build corrections', { evidence: 'Correct the tracking code.' })
  await action(builder, 'Record build complete', { evidence: 'Synthetic build corrected.' })
  await action(strategist, 'Pass Check', { confirm: 'I confirm the build passed Check.' })
  await action(builder, 'Record deployment pending', { evidence: 'Waiting for synthetic release window.' })
  await action(builder, 'Record deployment', {
    confirm: 'I confirm the email was deployed externally.', result: 'Deployment recorded.',
  })

  setPhase('strategist archives and restores with preserved history')
  await strategist.goto(appOrigin + '/completed')
  await strategist.getByRole('link', { name: title, exact: true }).click()
  await strategist.getByRole('button', { name: 'Archive email' }).click()
  await strategist.getByRole('button', { name: 'Confirm archive' }).click()
  await expect(strategist.getByText('Email archived.', { exact: true })).toBeVisible()
  await strategist.getByRole('link', { name: 'Archive', exact: true }).click()
  await strategist.getByRole('link', { name: title, exact: true }).click()
  await strategist.getByRole('button', { name: 'Restore to completed' }).click()
  await strategist.getByRole('button', { name: 'Confirm restore' }).click()
  await expect(strategist.getByText('Email restored to completed.', { exact: true })).toBeVisible()
  const history = strategist.getByRole('region', { name: 'Activity history' })
  await expect(history.getByText('Email archived', { exact: true })).toBeVisible()
  await expect(history.getByText('Email restored', { exact: true })).toBeVisible()
}
