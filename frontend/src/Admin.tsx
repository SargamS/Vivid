import { useEffect, useState, type FormEvent } from 'react'
import { api } from './api'
import { platforms } from './vivid-service'
import {
  Btn, Empty, Field, Head, Pill, Section, Tabs,
  control, cx, panel, prettyDate, useVivid
} from './vivid-ui'

const modules = [
  'Overview', 'Users', 'Contests', 'Daily problems',
  'Themes', 'Extension', 'Notifications', 'System'
]

type AnyRecord = Record<string, any>

const asArray = (value: any): AnyRecord[] =>
  Array.isArray(value) ? value : Array.isArray(value?.data) ? value.data : []

const dateText = (value: any) =>
  value ? new Date(value).toLocaleString() : '—'

const errorText = (error: any) =>
  error?.message || 'Something went wrong. Please try again.'

export default function Admin({ initial }: { initial?: string }) {
  const { toast } = useVivid()

  const [selected, setSelected] = useState(
    modules.includes(initial ?? '') ? initial! : 'Overview'
  )
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [analytics, setAnalytics] = useState<AnyRecord>({})
  const [users, setUsers] = useState<AnyRecord[]>([])
  const [contests, setContests] = useState<AnyRecord[]>([])
  const [problems, setProblems] = useState<AnyRecord[]>([])
  const [themes, setThemes] = useState<AnyRecord[]>([])
  const [integrations, setIntegrations] = useState<AnyRecord[]>([])
  const [announcements, setAnnouncements] = useState<AnyRecord[]>([])
  const [jobs, setJobs] = useState<AnyRecord>({})
  const [health, setHealth] = useState<AnyRecord>({})
  const [auditLogs, setAuditLogs] = useState<AnyRecord[]>([])
  const [settings, setSettings] = useState<AnyRecord[]>([])

  const [page, setPage] = useState(1)
  const [userTotal, setUserTotal] = useState(0)

  const isSuperAdmin = role === 'SUPER_ADMIN'

  const load = async (section = selected) => {
    setLoading(true)
    setError('')

    try {
      if (section === 'Overview') {
        const result = await api.get('/admin/analytics')
        setAnalytics(result ?? {})
      }

      if (section === 'Users') {
        const result = await api.get('/admin/users', {
          query: { page, limit: 50, q: search || undefined }
        })
        setUsers(asArray(result))
        setUserTotal(result?.meta?.total ?? asArray(result).length)
      }

      if (section === 'Contests') {
        const result = await api.get('/contests', {
          query: { page: 1, limit: 100 }
        })
        setContests(asArray(result))
      }

      if (section === 'Daily problems') {
        const result = await api.get('/problems', {
          query: { page: 1, limit: 100 }
        })
        setProblems(asArray(result))
      }

      if (section === 'Themes') {
        const result = await api.get('/admin/themes/submissions')
        setThemes(asArray(result))
      }

      if (section === 'Extension') {
        const result = await api.get('/admin/integrations')
        setIntegrations(asArray(result))
      }

      if (section === 'Notifications') {
        const result = await api.get('/admin/announcements')
        setAnnouncements(asArray(result))
      }

      if (section === 'System') {
        const [jobResult, healthResult, auditResult, settingsResult] =
          await Promise.all([
            api.get('/admin/jobs'),
            api.get('/admin/health'),
            api.get('/admin/audit-logs', {
              query: { page: 1, limit: 50 }
            }),
            api.get('/admin/settings')
          ])

        setJobs(jobResult ?? {})
        setHealth(healthResult ?? {})
        setAuditLogs(asArray(auditResult))
        setSettings(asArray(settingsResult))
      }
    } catch (err) {
      setError(errorText(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true

    api.get('/users/me')
      .then((result: AnyRecord) => {
        if (active) setRole(result?.role ?? '')
      })
      .catch(() => {
        if (active) setRole('')
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (role === 'ADMIN' || role === 'SUPER_ADMIN') {
      load(selected)
    }
  }, [role, selected, page])

  useEffect(() => {
    if (selected !== 'Users' || !role) return

    const timer = setTimeout(() => load('Users'), 350)
    return () => clearTimeout(timer)
  }, [search])

  const refresh = () => load()

  const notify = (message: string) => {
    toast(message)
    load()
  }

  const changeRole = async (user: AnyRecord) => {
    if (!isSuperAdmin) {
      toast('Only a Super Admin can change user roles.')
      return
    }

    const nextRole = user.role === 'USER' ? 'ADMIN' : 'USER'

    if (!confirm(`Change ${user.email}'s role to ${nextRole}?`)) return

    try {
      await api.put(`/admin/users/${user.id}/role`, {
        role: nextRole
      })
      notify('User role updated.')
    } catch (err) {
      setError(errorText(err))
    }
  }

  const changeStatus = async (user: AnyRecord) => {
    const nextStatus =
      user.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED'

    if (!confirm(
      `${nextStatus === 'SUSPENDED' ? 'Suspend' : 'Reactivate'} ${user.email}?`
    )) return

    try {
      await api.put(`/admin/users/${user.id}/status`, {
        status: nextStatus
      })
      notify(`User ${nextStatus === 'ACTIVE' ? 'reactivated' : 'suspended'}.`)
    } catch (err) {
      setError(errorText(err))
    }
  }

  const reviewTheme = async (theme: AnyRecord, decision: 'approved' | 'rejected') => {
    const version = Number(theme.currentVersion)

    if (!version) {
      setError('This theme does not have a valid version number.')
      return
    }

    if (!confirm(`${decision === 'approved' ? 'Approve' : 'Reject'} "${theme.name}"?`)) {
      return
    }

    try {
      await api.post(`/admin/themes/${theme.id}/review`, {
        decision,
        version
      })
      notify(`Theme ${decision}.`)
    } catch (err) {
      setError(errorText(err))
    }
  }

  const deleteTheme = async (theme: AnyRecord) => {
    if (!confirm(`Permanently remove "${theme.name}"?`)) return

    try {
      await api.delete(`/admin/themes/${theme.id}`)
      notify('Theme removed.')
    } catch (err) {
      setError(errorText(err))
    }
  }

  const deleteContest = async (contest: AnyRecord) => {
    if (!confirm(`Delete "${contest.name}"?`)) return

    try {
      await api.delete(`/admin/contests/${contest.id}`)
      notify('Contest deleted.')
    } catch (err) {
      setError(errorText(err))
    }
  }

  const publishAnnouncement = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)

    try {
      await api.post('/admin/announcements', {
        title: String(form.get('title')).trim(),
        body: String(form.get('body')).trim(),
        ...(String(form.get('url') ?? '').trim()
          ? { url: String(form.get('url')).trim() }
          : {})
      })

      e.currentTarget.reset()
      notify('Announcement published.')
    } catch (err) {
      setError(errorText(err))
    }
  }

  const runJob = async (name: string) => {
    if (!confirm(`Run "${name}" now?`)) return

    try {
      await api.post(`/admin/jobs/${encodeURIComponent(name)}/run`)
      notify(`Job "${name}" started.`)
    } catch (err) {
      setError(errorText(err))
    }
  }

  const toggleRegistration = async () => {
    const current = settings.find(s => s.key === 'registration_open')
    const next = current?.value !== true

    if (!confirm(`${next ? 'Open' : 'Close'} new registrations?`)) return

    try {
      await api.put('/admin/settings/registration_open', {
        value: next
      })
      notify(`Registration ${next ? 'opened' : 'closed'}.`)
    } catch (err) {
      setError(errorText(err))
    }
  }

  const matches = (value: string) =>
    value.toLowerCase().includes(search.trim().toLowerCase())

  if (!role) {
    return (
      <>
        <Head
          tag="Administration"
          title="Checking access…"
          desc="Verifying your account permissions."
        />
      </>
    )
  }

  if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
    return (
      <>
        <Head
          tag="Administration"
          title="Access restricted"
          desc="Your account does not have administrator permissions."
        />
        <Btn href="#home">Back to dashboard</Btn>
      </>
    )
  }

  const statCards = [
    [analytics.users ?? '—', 'Total users'],
    [analytics.verifiedUsers ?? '—', 'Verified users'],
    [analytics.newUsers7d ?? '—', 'New users · 7 days'],
    [analytics.activeDevices7d ?? '—', 'Active extension devices'],
    [analytics.contests ?? '—', 'Contests'],
    [analytics.problems ?? '—', 'Problems'],
    [analytics.themes ?? '—', 'Themes'],
    [analytics.pendingThemes ?? '—', 'Pending themes']
  ]

  return (
    <>
      <Head
        tag="Administration / Live backend"
        title="Admin console"
        desc={`Manage VIVID platform data. Signed in with ${role === 'SUPER_ADMIN' ? 'Super Admin' : 'Admin'} permissions.`}
      />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Pill tone="green">Backend connected</Pill>
        <Btn onClick={refresh} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh data'}
        </Btn>
      </div>

      <Tabs
        items={modules}
        value={selected}
        onChange={s => {
          setSelected(s)
          setSearch('')
          setPage(1)
          setError('')
        }}
      />

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-pink-300 bg-pink-50 p-3 text-sm text-pink-800"
        >
          {error}
        </div>
      )}

      {loading && (
        <p className="mt-3 text-sm text-muted">Loading live data…</p>
      )}

      {selected === 'Overview' && (
        <section className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {statCards.map(([value, label]) => (
            <article className={cx(panel, 'p-4')} key={label}>
              <span className="text-sm text-muted">{label}</span>
              <strong className="block font-display text-3xl font-extrabold">
                {value}
              </strong>
            </article>
          ))}

          <article className={cx(panel, 'col-span-2 p-4 lg:col-span-4')}>
            <h3 className="font-bold">Delivery status</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {asArray(analytics.deliveries).map(item => (
                <Pill key={item.status}>
                  {item.status}: {item.n}
                </Pill>
              ))}
              {!asArray(analytics.deliveries).length && (
                <span className="text-sm text-muted">No delivery data.</span>
              )}
            </div>
          </article>
        </section>
      )}

      {selected === 'Users' && (
        <section className={cx(panel, 'mt-4 grid gap-3 p-5')}>
          <Section title="User management" />
          <p className="text-sm text-muted">
            {userTotal} matching accounts. Role changes require Super Admin access.
          </p>

          <input
            value={search}
            onChange={e => {
              setSearch(e.target.value)
              setPage(1)
            }}
            className={control}
            placeholder="Search by name or email…"
          />

          <div className="divide-y divide-line">
            {users.map(user => (
              <div
                key={user.id}
                className="flex flex-wrap items-center gap-2 py-3"
              >
                <div className="min-w-40 flex-1">
                  <strong>{user.displayName || 'Unnamed user'}</strong>
                  <p className="break-all text-sm text-muted">{user.email}</p>
                  <p className="text-xs text-muted">
                    Joined {dateText(user.createdAt)}
                  </p>
                </div>

                <Pill tone={user.status === 'SUSPENDED' ? 'pink' : 'green'}>
                  {user.status}
                </Pill>
                <Pill>{user.role}</Pill>

                <Btn onClick={() => changeStatus(user)}>
                  {user.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}
                </Btn>

                {isSuperAdmin && (
                  <Btn onClick={() => changeRole(user)}>
                    {user.role === 'USER' ? 'Make admin' : 'Make user'}
                  </Btn>
                )}
              </div>
            ))}

            {!users.length && !loading && (
              <Empty title="No matching users" />
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <Btn disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
              Previous
            </Btn>
            <span className="text-sm text-muted">Page {page}</span>
            <Btn
              disabled={users.length < 50}
              onClick={() => setPage(p => p + 1)}
            >
              Next
            </Btn>
          </div>
        </section>
      )}

      {selected === 'Contests' && (
        <section className={cx(panel, 'mt-4 grid gap-3 p-5')}>
          <Section title="Contest management" />
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => load('Contests')}>Refresh contests</Btn>
            <Btn href="#admin/system">System status</Btn>
          </div>

          <div className="max-h-125 divide-y divide-line overflow-auto">
            {contests
              .filter(c => matches(`${c.name} ${c.platform}`))
              .map(contest => (
                <div
                  key={contest.id}
                  className="flex flex-wrap items-center gap-2 py-3"
                >
                  <div className="min-w-40 flex-1">
                    <strong>{contest.name}</strong>
                    <p className="text-sm text-muted">
                      {contest.platform} · {dateText(contest.startsAt)}
                    </p>
                    {contest.url && (
                      <a
                        href={contest.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm underline"
                      >
                        Contest link
                      </a>
                    )}
                  </div>
                  <Btn onClick={() => deleteContest(contest)}>
                    Delete
                  </Btn>
                </div>
              ))}

            {!contests.length && !loading && (
              <Empty title="No contests found" />
            )}
          </div>

          <p className="text-xs text-muted">
            Add or correct contests using the form below. The backend identifies
            contests by platform and external ID.
          </p>

          <AdminContestForm onSaved={() => load('Contests')} />
        </section>
      )}

      {selected === 'Daily problems' && (
        <section className={cx(panel, 'mt-4 grid gap-3 p-5')}>
          <Section title="Problem catalogue" />
          <p className="text-sm text-muted">
            Import real problems in bulk. The backend accepts up to 500 problems
            per import. Individual catalogue problem editing and deletion are
            not provided by this admin API.
          </p>

          <AdminProblemImport onSaved={() => load('Daily problems')} />

          <div className="max-h-100 divide-y divide-line overflow-auto">
            {problems.map(row => {
              const problem = row.problem ?? row
              return (
                <div key={problem.id} className="py-3">
                  <strong>{problem.title}</strong>
                  <p className="text-sm text-muted">
                    {problem.platform} · {problem.difficulty || 'Unrated'}
                  </p>
                </div>
              )
            })}

            {!problems.length && !loading && (
              <Empty title="No problems found" />
            )}
          </div>
        </section>
      )}

      {selected === 'Themes' && (
        <section className={cx(panel, 'mt-4 grid gap-3 p-5')}>
          <Section title="Theme moderation" />
          <p className="text-sm text-muted">
            These are themes awaiting review. Approval is version-checked by
            the backend to prevent approving a theme that changed during review.
          </p>

          <div className="max-h-125 divide-y divide-line overflow-auto">
            {themes
              .filter(t => matches(`${t.name} ${t.category}`))
              .map(theme => (
                <div
                  key={theme.id}
                  className="flex flex-wrap items-center gap-2 py-3"
                >
                  <div className="min-w-40 flex-1">
                    <strong>{theme.name}</strong>
                    <p className="text-sm text-muted">
                      {theme.category} · Version {theme.currentVersion}
                    </p>
                    <Pill>Pending review</Pill>
                  </div>

                  <Btn onClick={() => reviewTheme(theme, 'approved')}>
                    Approve
                  </Btn>
                  <Btn onClick={() => reviewTheme(theme, 'rejected')}>
                    Reject
                  </Btn>
                  <Btn onClick={() => deleteTheme(theme)}>
                    Delete
                  </Btn>
                </div>
              ))}

            {!themes.length && !loading && (
              <Empty title="No pending theme submissions" />
            )}
          </div>

          <ThemeCategoryForm onSaved={() => load('Themes')} />
        </section>
      )}

      {selected === 'Extension' && (
        <section className={cx(panel, 'mt-4 grid gap-3 p-5')}>
          <Section title="Extension integrations" />
          <p className="text-sm text-muted">
            Live platform integration and adapter capabilities from the backend.
          </p>

          <div className="divide-y divide-line">
            {integrations.map(item => (
              <div
                key={item.slug}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <strong>{item.name || item.slug}</strong>
                  <p className="text-sm text-muted">
                    {item.slug} · Minimum extension version:{' '}
                    {item.minExtensionVersion || 'Not specified'}
                  </p>
                </div>
                <Pill tone={item.enabled ? 'green' : 'pink'}>
                  {item.enabled ? 'Enabled' : 'Disabled'}
                </Pill>
                <span className="text-xs text-muted">
                  Theming: {item.themingSupported ? 'Supported' : 'Not supported'}
                </span>
              </div>
            ))}

            {!integrations.length && !loading && (
              <Empty title="No integration data available" />
            )}
          </div>

          <p className="text-xs text-muted">
            Platform settings can be updated through the backend API. This
            screen currently displays their live status.
          </p>
        </section>
      )}

      {selected === 'Notifications' && (
        <section className={cx(panel, 'mt-4 grid gap-3 p-5')}>
          <Section title="Announcements" />
          <form
            className="grid gap-3 rounded-xl border border-line p-4"
            onSubmit={publishAnnouncement}
          >
            <h3 className="font-bold">Publish announcement</h3>

            <Field name="Title">
              <input
                className={control}
                name="title"
                required
                maxLength={150}
              />
            </Field>

            <Field name="Message">
              <textarea
                className={control}
                name="body"
                required
                maxLength={2000}
                rows={4}
              />
            </Field>

            <Field name="HTTPS link (optional)">
              <input
                className={control}
                name="url"
                type="url"
                placeholder="https://example.com"
              />
            </Field>

            <Btn submit style="primary" className="justify-self-start">
              Publish announcement
            </Btn>
          </form>

          <h3 className="font-bold">Previous announcements</h3>

          <div className="divide-y divide-line">
            {announcements.map(item => (
              <article key={item.id} className="py-3">
                <strong>{item.title}</strong>
                <p className="mt-1 text-sm text-muted">{item.body}</p>
                <p className="mt-1 text-xs text-muted">
                  {dateText(item.createdAt)}
                </p>
              </article>
            ))}

            {!announcements.length && !loading && (
              <Empty title="No announcements yet" />
            )}
          </div>
        </section>
      )}

      {selected === 'System' && (
        <section className={cx(panel, 'mt-4 grid gap-4 p-5')}>
          <Section title="System health" />

          <div className="grid gap-3 sm:grid-cols-2">
            <SystemStat label="Database response" value={
              health.databaseMs != null ? `${health.databaseMs} ms` : '—'
            } />
            <SystemStat label="Server uptime" value={
              health.uptimeSeconds != null
                ? `${Math.floor(health.uptimeSeconds / 3600)}h ${Math.floor((health.uptimeSeconds % 3600) / 60)}m`
                : '—'
            } />
            <SystemStat label="Email service" value={
              health.mail ? 'Enabled' : 'Disabled'
            } />
            <SystemStat label="Web push" value={
              health.webPush ? 'Enabled' : 'Disabled'
            } />
            <SystemStat label="Jobs with failures" value={
              asArray(health.failingJobs).length
            } />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">Registration settings</h3>
            <Btn onClick={toggleRegistration} disabled={!isSuperAdmin}>
              {settings.find(s => s.key === 'registration_open')?.value === true
                ? 'Close registrations'
                : 'Open registrations'}
            </Btn>
          </div>

          {!isSuperAdmin && (
            <p className="text-xs text-muted">
              Only a Super Admin can change registration settings.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">Scheduled jobs</h3>
          </div>

          <div className="divide-y divide-line">
            {asArray(jobs.jobs).map(job => (
              <div
                key={job.name}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <div>
                  <strong>{job.name}</strong>
                  <p className="text-xs text-muted">
                    Runs every {job.everyMinutes} minutes
                  </p>
                </div>
                <Btn onClick={() => runJob(job.name)}>Run now</Btn>
              </div>
            ))}

            {!asArray(jobs.jobs).length && !loading && (
              <Empty title="No scheduled jobs available" />
            )}
          </div>

          <h3 className="font-bold">Recent job runs</h3>
          <div className="max-h-70 divide-y divide-line overflow-auto">
            {asArray(jobs.recent).map((run, index) => (
              <div key={run.id ?? index} className="py-2 text-sm">
                <strong>{run.jobName ?? run.name ?? 'Scheduled job'}</strong>
                <p className="text-muted">
                  {run.status ?? 'Unknown'} · {dateText(run.startedAt)}
                </p>
              </div>
            ))}
            {!asArray(jobs.recent).length && (
              <p className="text-sm text-muted">No recent job runs.</p>
            )}
          </div>

          <h3 className="font-bold">Audit trail</h3>
          <div className="max-h-100 divide-y divide-line overflow-auto">
            {auditLogs.map((item, index) => (
              <div key={item.id ?? index} className="py-2 text-sm">
                <strong>{item.action}</strong>
                <p className="text-muted">
                  {item.target || '—'} · {dateText(item.createdAt)}
                </p>
              </div>
            ))}
            {!auditLogs.length && (
              <p className="text-sm text-muted">No audit records found.</p>
            )}
          </div>
        </section>
      )}
    </>
  )
}

function SystemStat({ label, value }: { label: string; value: any }) {
  return (
    <article className={cx(panel, 'p-4')}>
      <span className="text-sm text-muted">{label}</span>
      <strong className="mt-1 block text-xl font-bold">{value}</strong>
    </article>
  )
}

function AdminContestForm({ onSaved }: { onSaved: () => void }) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)

    setSaving(true)
    setError('')

    try {
      await api.post('/admin/contests', {
        platform: String(form.get('platform')),
        externalId: String(form.get('externalId')).trim(),
        name: String(form.get('name')).trim(),
        url: String(form.get('url')).trim(),
        startsAt: new Date(String(form.get('startsAt'))).toISOString(),
        endsAt: new Date(String(form.get('endsAt'))).toISOString()
      })

      e.currentTarget.reset()
      onSaved()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 rounded-xl border border-line p-4">
      <h3 className="font-bold">Add or correct a contest</h3>

      <Field name="Platform slug">
        <input
          className={control}
          name="platform"
          required
          placeholder="codeforces"
        />
      </Field>

      <Field name="External ID">
        <input className={control} name="externalId" required />
      </Field>

      <Field name="Contest name">
        <input className={control} name="name" required maxLength={300} />
      </Field>

      <Field name="Contest URL">
        <input className={control} name="url" type="url" required />
      </Field>

      <Field name="Starts at">
        <input className={control} name="startsAt" type="datetime-local" required />
      </Field>

      <Field name="Ends at">
        <input className={control} name="endsAt" type="datetime-local" required />
      </Field>

      {error && <p role="alert" className="text-sm text-pink-700">{error}</p>}

      <Btn submit style="primary" disabled={saving} className="justify-self-start">
        {saving ? 'Saving…' : 'Save contest'}
      </Btn>
    </form>
  )
}

function AdminProblemImport({ onSaved }: { onSaved: () => void }) {
  const [json, setJson] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const example = `[
  {
    "platform": "codeforces",
    "externalId": "1A",
    "title": "Theatre Square",
    "url": "https://codeforces.com/problemset/problem/1/A",
    "difficulty": "Easy",
    "rating": 800,
    "tags": ["math", "implementation"]
  }
]`

  const submit = async () => {
    setError('')

    let parsed: any

    try {
      parsed = JSON.parse(json)
      if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 500) {
        throw new Error('Enter a JSON array containing 1–500 problems.')
      }
    } catch (err) {
      setError(errorText(err))
      return
    }

    setSaving(true)

    try {
      const result = await api.post('/admin/problems/import', {
        problems: parsed
      })

      toastImport(result?.imported)
      setJson('')
      onSaved()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid gap-3 rounded-xl border border-line p-4">
      <h3 className="font-bold">Bulk import problems</h3>
      <p className="text-sm text-muted">
        Paste a JSON array. Each problem needs a platform slug, external ID,
        title and URL belonging to that platform.
      </p>

      <textarea
        className={control}
        rows={12}
        value={json}
        onChange={e => setJson(e.target.value)}
        placeholder={example}
        spellCheck={false}
      />

      {error && <p role="alert" className="text-sm text-pink-700">{error}</p>}

      <Btn
        onClick={submit}
        style="primary"
        disabled={saving || !json.trim()}
        className="justify-self-start"
      >
        {saving ? 'Importing…' : 'Import problems'}
      </Btn>
    </div>
  )
}

function toastImport(count: any) {
  // The parent refreshes the problem catalogue after a successful import.
  console.info(`Imported ${count ?? 'the submitted'} problems.`)
}

function ThemeCategoryForm({ onSaved }: { onSaved: () => void }) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const name = String(form.get('name')).trim()
    const slug = String(form.get('slug')).trim().toLowerCase()
    const position = Number(form.get('position') || 0)

    setError('')
    setSaving(true)

    try {
      await api.put(`/admin/theme-categories/${encodeURIComponent(slug)}`, {
        name,
        position
      })

      e.currentTarget.reset()
      onSaved()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 rounded-xl border border-line p-4">
      <h3 className="font-bold">Create or update a theme category</h3>

      <Field name="Category name">
        <input className={control} name="name" required maxLength={60} />
      </Field>

      <Field name="Category slug">
        <input
          className={control}
          name="slug"
          required
          pattern="[a-z0-9-]{2,60}"
          placeholder="minimal"
        />
      </Field>

      <Field name="Display position">
        <input
          className={control}
          name="position"
          type="number"
          defaultValue="0"
        />
      </Field>

      {error && <p role="alert" className="text-sm text-pink-700">{error}</p>}

      <Btn submit style="primary" disabled={saving} className="justify-self-start">
        {saving ? 'Saving…' : 'Save category'}
      </Btn>
    </form>
  )
}


// Backward compatibility: App.tsx still imports AdminForm.
// Admin actions are now handled directly inside the Admin dashboard.
export function AdminForm({
  kind,
  itemId,
  close,
}: {
  kind: string;
  itemId?: string;
  close: () => void;
}) {
  return null;
}

