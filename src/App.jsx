import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from './supabaseClient'
import heroPhoto from './assets/shine-hero.jpg'

/* ============================================================
   Shine Dance Studio — public site
   Reads the live schedule from the same Supabase project as the
   admin tool.
   ============================================================ */

// Fetches admin-editable copy from the `site_content` table (Admin → Site
// Content). Pass in the defaults for exactly the keys this component needs;
// if the table is empty, unreachable, or missing a key, the default is used
// instead — nothing on the live site can break from this, it can only get
// overridden once Corrie deliberately edits something.
function useSiteContent(defaults) {
  const [content, setContent] = useState(defaults)
  useEffect(() => {
    if (!supabase) return
    (async () => {
      const { data } = await supabase.from('site_content').select('key, value').in('key', Object.keys(defaults))
      if (data && data.length) {
        setContent((c) => {
          const merged = { ...c }
          for (const row of data) if (row.value) merged[row.key] = row.value
          return merged
        })
      }
    })()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- defaults is a fresh object each render by design; only fetch once on mount
  return content
}

// A plain name@domain address. Checked before anything is sent, so a typo
// is caught while the family is still on the form.
const EMAIL_OK = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/

// A box real visitors never see or fill. Simple form-filling bots fill
// every box they find, which is how they give themselves away. It is
// hidden from sight, from the keyboard and from screen readers.
function BotTrap({ value, onChange }) {
  return (
    <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden' }}>
      <label>Leave this box empty<input type="text" name="website" tabIndex={-1} autoComplete="off" value={value} onChange={onChange} /></label>
    </div>
  )
}

const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const BUCKET = 'site-photos'

// The recital settings row, read once per page and shared by the menu, the
// banner, the footer link and the tickets page, instead of each asking
// the database separately. Resolves to { data, error }.
let recitalSettingsPromise = null
function loadRecitalSettings() {
  if (!supabase) return Promise.resolve({ data: null, error: null })
  if (!recitalSettingsPromise) {
    recitalSettingsPromise = supabase.from('recital_settings').select('*').eq('id', 1).maybeSingle()
      .then(({ data, error }) => ({ data: data || null, error: error || null }), (error) => ({ data: null, error }))
  }
  return recitalSettingsPromise
}

// Optional recital banner on the main page (Admin → Recital → Tickets Page).
// Shows only while the tickets page is Coming soon or Open, so it goes away
// by itself when the page is set back to Hidden after the show.
function RecitalBanner() {
  const [settings, setSettings] = useState(null)
  useEffect(() => {
    if (!supabase) return
    loadRecitalSettings().then(({ data, error }) => {
      if (error) { console.error('RecitalBanner: could not read recital settings —', error); return }
      setSettings(data || null)
    })
  }, [])
  if (!settings || settings.home_banner_enabled !== true) return null
  const mode = ticketsPageMode(settings)
  if (mode === 'hidden') return null
  const text = settings.home_banner_text || (mode === 'open' ? 'Recital tickets are open! Reserve your seats.' : 'Recital tickets are coming soon.')
  return (
    <div className="recital-banner">
      <p><span>{text}</span> <a href="/tickets">{mode === 'open' ? (settings.issue_tickets === false ? 'Reserve seats' : 'Reserve tickets') : 'Learn more'} →</a></p>
    </div>
  )
}

function AnnouncementBanner() {
  const [items, setItems] = useState([])
  useEffect(() => {
    if (!supabase) return
    ;(async () => {
      const { data, error } = await supabase.from('announcements').select('title, message, starts_on, ends_on').eq('active', true)
      if (error) { console.error('AnnouncementBanner: could not load announcements —', error); return }
      // Local calendar date, not UTC. toISOString() returns UTC, which in
      // Pacific time rolls over to "tomorrow" in the late afternoon — so an
      // announcement set to end today would vanish from the site around
      // 5pm on its final day instead of at midnight. Same class of bug as
      // the recital deadline one.
      const now = new Date()
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      setItems((data || []).filter((a) => (!a.starts_on || a.starts_on <= today) && (!a.ends_on || a.ends_on >= today)))
    })()
  }, [])
  if (!items.length) return null
  return (
    <div className="announce">
      {items.map((a, i) => (
        <p key={i}><strong>{a.title}</strong>{a.message ? <> — {a.message}</> : null}</p>
      ))}
    </div>
  )
}

// Fade-up on scroll
function Reveal({ children, className = '', id }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const obs = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); obs.unobserve(e.target) } }),
      { threshold: 0.12 }
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  return <section ref={ref} id={id} className={`reveal ${className}`}>{children}</section>
}

// alwaysSolid: pages with a light background at the top (Gallery, Policies)
// need the readable version of the bar from the start, not only after scrolling.
function Nav({ alwaysSolid = false }) {
  const [solid, setSolid] = useState(false)
  const ticketsOn = useTicketsPageEnabled()
  // Phones and small tablets: the links fold into a Menu button. Before,
  // the phone layout simply hid every link except Register, so phone
  // visitors had no way to reach the Gallery, Policies, Donate, Volunteer
  // or "Just have questions?" from the top of the page.
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])
  const [showInterest, setShowInterest] = useState(false)
  const [iForm, setIForm] = useState({ name: '', email: '', phone: '', message: '', website: '' })
  const [iBusy, setIBusy] = useState(false)
  const [iDone, setIDone] = useState(false)
  const [iErr, setIErr] = useState('')
  // Second "Volunteer with us" entry point, same form/table as the one in
  // the Support section further down the page — just more visible at the
  // top for people who'd rather not scroll to find it. Self-contained here
  // the same way "Just have questions?" is, rather than sharing state with
  // the Support component.
  const [showVol, setShowVol] = useState(false)
  const [vForm, setVForm] = useState({ name: '', email: '', phone: '', message: '', website: '' })
  const [vBusy, setVBusy] = useState(false)
  const [vDone, setVDone] = useState(false)
  const [vErr, setVErr] = useState('')
  const setV = (k) => (e) => setVForm({ ...vForm, [k]: e.target.value })
  async function submitVolunteer() {
    setVErr('')
    if (!vForm.name.trim()) { setVErr('Please add your name.'); return }
    if (!vForm.email.trim() && !vForm.phone.trim()) { setVErr('Please add an email or phone so we can reach you.'); return }
    if (vForm.email.trim() && !EMAIL_OK.test(vForm.email.trim())) { setVErr('That email address doesn\'t look right. Please check it.'); return }
    if (vForm.website) { setVDone(true); return }
    if (!supabase) { setVErr('Not connected yet — please email shineGHFC@gmail.com directly.'); return }
    setVBusy(true)
    const { error } = await supabase.from('volunteer_inquiries').insert({
      name: vForm.name.trim(), email: vForm.email.trim() || null,
      phone: vForm.phone.trim() || null, message: vForm.message.trim() || null,
    })
    setVBusy(false)
    if (error) { console.error('Nav: volunteer inquiry insert failed —', error); setVErr('Something went wrong — please email shineGHFC@gmail.com.'); return }
    setVDone(true)
  }
  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 40)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  const setI = (k) => (e) => setIForm({ ...iForm, [k]: e.target.value })
  async function submitInterest() {
    setIErr('')
    if (!iForm.name.trim()) { setIErr('Please add your name.'); return }
    if (!iForm.email.trim()) { setIErr('Please add an email so we can reach you.'); return }
    if (!EMAIL_OK.test(iForm.email.trim())) { setIErr('That email address doesn\'t look right. Please check it.'); return }
    if (iForm.website) { setIDone(true); return }
    if (!supabase) { setIErr('Not connected yet — please email shineGHFC@gmail.com directly.'); return }
    setIBusy(true)
    const { error } = await supabase.from('contact_interest').insert({
      name: iForm.name.trim(), email: iForm.email.trim(), phone: iForm.phone.trim() || null, message: iForm.message.trim() || null,
    })
    setIBusy(false)
    if (error) { console.error('Nav: interest signup insert failed —', error); setIErr('Something went wrong — please email shineGHFC@gmail.com.'); return }
    setIDone(true)
  }
  return (
    <>
      <nav className={`nav ${solid || alwaysSolid || menuOpen ? 'solid' : ''}${menuOpen ? ' menu-open' : ''}`}>
        <div className="nav-in">
          <a href="/" className="logo">Shine<span>.</span></a>
          <div className="nav-links">
            <a href="/#classes">Classes</a>
            <a href="/#instructors">Our Team</a>
            <a href="/gallery">Gallery</a>
            {ticketsOn && <a href="/tickets">Recital Tickets</a>}
            <a href="/policies">Policies &amp; Forms</a>
            <button className="nav-text-btn" onClick={() => { setShowVol(true); setVDone(false); setVErr('') }}>Volunteer with us</button>
            <button className="nav-text-btn" onClick={() => { setShowInterest(true); setIDone(false); setIErr('') }}>Just have questions?</button>
            <a href={REGISTRATION_DONATION_URL} target="_blank" rel="noreferrer" className="nav-text-btn">Donate</a>
            <a href="/#register" className="nav-cta">Register</a>
            <button type="button" className="nav-menu-btn" aria-expanded={menuOpen} aria-controls="nav-mobile" onClick={() => setMenuOpen((o) => !o)}>{menuOpen ? '✕ Close' : '☰ Menu'}</button>
          </div>
        </div>
        {menuOpen && (
          <div className="nav-mobile" id="nav-mobile">
            <a href="/#classes" onClick={() => setMenuOpen(false)}>Classes</a>
            <a href="/#instructors" onClick={() => setMenuOpen(false)}>Our Team</a>
            <a href="/gallery" onClick={() => setMenuOpen(false)}>Gallery</a>
            {ticketsOn && <a href="/tickets" onClick={() => setMenuOpen(false)}>Recital Tickets</a>}
            <a href="/policies" onClick={() => setMenuOpen(false)}>Policies &amp; Forms</a>
            <button type="button" onClick={() => { setMenuOpen(false); setShowVol(true); setVDone(false); setVErr('') }}>Volunteer with us</button>
            <button type="button" onClick={() => { setMenuOpen(false); setShowInterest(true); setIDone(false); setIErr('') }}>Just have questions?</button>
            <a href={REGISTRATION_DONATION_URL} target="_blank" rel="noreferrer" onClick={() => setMenuOpen(false)}>Donate</a>
          </div>
        )}
      </nav>
      {showVol && (
        <div className="vol-overlay" onClick={() => setShowVol(false)}>
          <div className="vol-modal" onClick={(e) => e.stopPropagation()}>
            {vDone ? (
              <div style={{ textAlign: 'center', padding: '10px 4px' }}>
                <div style={{ fontSize: 40, marginBottom: 10 }}>🙌</div>
                <h3 style={{ marginBottom: 8 }}>Thank you, {vForm.name.split(' ')[0]}!</h3>
                <p style={{ color: 'var(--ink-soft)', fontSize: 15 }}>Corrie will reach out about serving with Shine.</p>
                <button className="btn-primary" style={{ marginTop: 18 }} onClick={() => setShowVol(false)}>Close</button>
              </div>
            ) : (
              <>
                <h3 style={{ marginBottom: 4 }}>Volunteer with Shine</h3>
                <p style={{ color: 'var(--ink-soft)', fontSize: 14, marginBottom: 18 }}>Tell us a little about you and Corrie will be in touch.</p>
                {vErr && <div className="vol-err">{vErr}</div>}
                <BotTrap value={vForm.website} onChange={setV('website')} />
                <div className="vol-fg"><label htmlFor="fld-1">Your name</label><input id="fld-1" maxLength={160} value={vForm.name} onChange={setV('name')} placeholder="Name" /></div>
                <div className="vol-fg"><label htmlFor="fld-2">Email</label><input id="fld-2" type="email" maxLength={254} value={vForm.email} onChange={setV('email')} placeholder="you@email.com" /></div>
                <div className="vol-fg"><label htmlFor="fld-3">Phone</label><input id="fld-3" type="tel" maxLength={40} value={vForm.phone} onChange={setV('phone')} placeholder="(000) 000-0000" /></div>
                <div className="vol-fg"><label htmlFor="fld-4">How would you like to help? (optional)</label><textarea id="fld-4" maxLength={4000} value={vForm.message} onChange={setV('message')} rows={3} placeholder="Greeter, Class Helper, Unlock on Monday, etc." /></div>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 6 }}>
                  <button className="btn-outline" onClick={() => setShowVol(false)}>Cancel</button>
                  <button className="btn-primary" onClick={submitVolunteer} disabled={vBusy}>{vBusy ? 'Sending…' : 'Send'}</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {showInterest && (
        <div className="vol-overlay" onClick={() => setShowInterest(false)}>
          <div className="vol-modal" onClick={(e) => e.stopPropagation()}>
            {iDone ? (
              <div style={{ textAlign: 'center', padding: '10px 4px' }}>
                <div style={{ fontSize: 40, marginBottom: 10 }}>👋</div>
                <h3 style={{ marginBottom: 8 }}>You're on the list!</h3>
                <p style={{ color: 'var(--ink-soft)', fontSize: 15 }}>We'll reach out when there's news or a new class opens up.</p>
                <button className="btn-primary" style={{ marginTop: 18 }} onClick={() => setShowInterest(false)}>Close</button>
              </div>
            ) : (
              <>
                <h3 style={{ marginBottom: 4 }}>Not ready to enroll yet?</h3>
                <p style={{ color: 'var(--ink-soft)', fontSize: 14, marginBottom: 18 }}>Add your info and we'll keep you posted — no commitment, no registration needed.</p>
                {iErr && <div className="vol-err">{iErr}</div>}
                <BotTrap value={iForm.website} onChange={setI('website')} />
                <div className="vol-fg"><label htmlFor="fld-5">Your name</label><input id="fld-5" maxLength={160} value={iForm.name} onChange={setI('name')} placeholder="Name" /></div>
                <div className="vol-fg"><label htmlFor="fld-6">Email</label><input id="fld-6" type="email" maxLength={254} value={iForm.email} onChange={setI('email')} placeholder="you@email.com" /></div>
                <div className="vol-fg"><label htmlFor="fld-7">Phone (optional)</label><input id="fld-7" type="tel" maxLength={40} value={iForm.phone} onChange={setI('phone')} placeholder="(000) 000-0000" /></div>
                <div className="vol-fg"><label htmlFor="fld-8">Anything you'd like us to know? (optional)</label><textarea id="fld-8" maxLength={4000} value={iForm.message} onChange={setI('message')} rows={2} /></div>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 6 }}>
                  <button className="btn-outline" onClick={() => setShowInterest(false)}>Cancel</button>
                  <button className="btn-primary" onClick={submitInterest} disabled={iBusy}>{iBusy ? 'Sending…' : 'Keep me posted'}</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}

function Hero() {
  // Loads the real hero photo before ever showing it, instead of showing
  // one photo then swapping to another a moment later — that swap was the
  // "flash" Corrie flagged (happens on first load, and again every time
  // someone navigates back from /policies, since that's a full page
  // reload). A solid navy gradient shows until the real photo is
  // confirmed ready, then it fades in — never shows something wrong.
  const [photo, setPhoto] = useState(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let cancelled = false
    async function resolveUrl() {
      if (!supabase) return heroPhoto
      try {
        const { data } = await supabase.storage.from(BUCKET).list('', { limit: 100 })
        const hero = (data || []).find((f) => f.name === 'hero.jpg')
        if (hero) {
          const url = supabase.storage.from(BUCKET).getPublicUrl('hero.jpg').data.publicUrl
          return url + '?v=' + Date.parse(hero.updated_at || hero.created_at || Date.now())
        }
      } catch (e) {
        console.error('Hero: could not resolve the uploaded hero photo, using the bundled one —', e)
      }
      return heroPhoto
    }
    resolveUrl().then((url) => {
      const img = new Image()
      img.onload = () => { if (!cancelled) { setPhoto(url); setReady(true) } }
      img.onerror = () => { if (!cancelled) { setPhoto(heroPhoto); setReady(true) } }
      img.src = url
    })
    return () => { cancelled = true }
  }, [])
  const sc = useSiteContent({
    hero_headline: 'Shining the Light of Jesus.',
    hero_subtext: 'Free classes for our community. Shining God\u2019s love to students and families.',
    hero_verse: '"Let your light shine before others, that they may see your good deeds and glorify your Father in heaven." — Matthew 5:16',
    donation_badge: 'Shine runs on volunteers and donations. Classes are free, but a $100 donation is suggested per family at registration for those who are able.',
  })
  return (
    <header className="hero" id="top">
      <div className="hero-bg">
        <div className={`hero-photo ${ready ? 'is-ready' : ''}`} style={photo ? { backgroundImage: `url(${photo})` } : undefined} />
      </div>
      <div className="hero-scrim" />
      <div className="hero-in">
        <span className="hero-eyebrow">Granada Heights Friends Church</span>
        <h1>{sc.hero_headline}</h1>
        <p className="hero-verse">{sc.hero_verse}</p>
        <p>{sc.hero_subtext}</p>
        <div className="hero-actions">
          <a href="#register" className="btn-primary">Register your dancer</a>
          <a href="#classes" className="btn-ghost">See the schedule</a>
        </div>
        <div className="hero-badge">✦ <span>{sc.donation_badge}</span></div>
      </div>
    </header>
  )
}

function Mission() {
  const sc = useSiteContent({
    mission_headline: 'Free dance classes for our community, connecting students with Christ.',
    mission_body: 'Shine Dance Studio is a ministry of Granada Heights Friends Church. We\u2019re excited to offer free dance classes to children and youth in our community, at a variety of levels from beginning to advanced, starting at age 5. No dance experience is needed to jump in!',
    mission_chip_level: 'Beginning to advanced',
  })
  return (
    <section className="mission">
      <div className="section">
        <span className="eyebrow">Why Shine</span>
        <h2>{sc.mission_headline}</h2>
        <p>{sc.mission_body}</p>
        <div className="mission-points">
          <div className="chip"><b>✦</b> Always free</div>
          <div className="chip"><b>✦</b> Ages 5 and up</div>
          <div className="chip"><b>✦</b> {sc.mission_chip_level}</div>
          <div className="chip"><b>✦</b> No experience needed</div>
        </div>
      </div>
    </section>
  )
}

function Schedule() {
  // Starts as null (loading), NOT as a hardcoded schedule. This used to be
  // seeded with a FALLBACK_SCHEDULE constant copied from the church website
  // at some point in the past, which caused two real problems:
  //   1. Every single page load painted that stale schedule first, before
  //      the live data arrived — so every visitor saw a flash of class
  //      names and times that were no longer accurate.
  //   2. On a failed fetch it stayed on screen permanently, and the error
  //      message below ("times above may be out of date") sat underneath a
  //      full, confident-looking schedule that was simply wrong.
  // Those times had genuinely drifted from the real classes. Showing
  // nothing is better than showing a parent a class that doesn't exist.
  const [days, setDays] = useState(null)
  const [live, setLive] = useState(false)
  // "List" and the old "Weekly calendar" view were nearly identical —
  // both were just classes grouped by day, styled slightly differently.
  // Keeping the List layout under the name Corrie wants, and building an
  // actual grid (time rows × day columns, like a printed schedule) as the
  // genuinely different second option.
  const [view, setView] = useState('list')
  // Tracks whether the live fetch actually failed, as distinct from still
  // loading — the two need to look completely different to a parent.
  const [scheduleFailed, setScheduleFailed] = useState(false)

  useEffect(() => {
    if (!supabase) { setScheduleFailed(true); return }
    ;(async () => {
      const [{ data: rawData, error }, { data: counts }] = await Promise.all([
        supabase.from('classes').select('id, name, level, day_of_week, start_time, end_time, capacity, min_age, max_age, season').eq('active', true),
        supabase.rpc('class_enrollment_counts'),
      ])
      if (error || !rawData || rawData.length === 0) {
        console.error('Schedule: could not load live classes —', error)
        setScheduleFailed(true)
        return
      }
      // Only show the most recent season on the public schedule so old
      // years don't linger after a rollover.
      const seasons = [...new Set(rawData.map((c) => c.season || ''))].sort().reverse()
      const data = seasons.length > 1 ? rawData.filter((c) => (c.season || '') === seasons[0]) : rawData
      const countMap = {}
      for (const r of counts || []) countMap[r.class_id] = Number(r.enrolled)
      const toMin = (t) => {
        const m = (t || '').match(/(\d+):(\d+)\s*(AM|PM)?/i)
        if (!m) return 9999
        let h = +m[1]; const ap = (m[3] || '').toUpperCase()
        if (ap === 'PM' && h !== 12) h += 12
        if (ap === 'AM' && h === 12) h = 0
        return h * 60 + +m[2]
      }
      const grouped = {}
      for (const c of data) {
        const day = c.day_of_week || 'Other'
        if (!grouped[day]) grouped[day] = []
        const ageRange = (c.min_age || c.max_age) ? `Ages ${c.min_age || 0}${c.max_age ? `–${c.max_age}` : '+'}` : ''
        grouped[day].push({
          name: c.name,
          age: c.level || ageRange,
          time: c.start_time ? `${c.start_time}${c.end_time ? `–${c.end_time}` : ''}` : '',
          sortKey: toMin(c.start_time),
          full: !!(c.capacity && (countMap[c.id] || 0) >= c.capacity),
        })
      }
      for (const day of Object.keys(grouped)) grouped[day].sort((x, y) => x.sortKey - y.sortKey)
      setDays(grouped)
      setLive(true)
    })()
  }, [])

  const orderedDays = days ? Object.keys(days).sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b)) : []

  // Grid view: one row per distinct start time across the whole schedule,
  // one column per day that actually has classes. A class lands in the row
  // matching its own start time, in its day's column — same idea as a
  // printed studio schedule / spreadsheet.
  const timeSlots = [...new Set(orderedDays.flatMap((d) => days[d].map((c) => c.sortKey)))]
    .sort((a, b) => a - b)
    .map((sortKey) => ({ sortKey, label: orderedDays.flatMap((d) => days[d]).find((c) => c.sortKey === sortKey)?.time?.split('–')[0]?.trim() || '' }))

  return (
    <Reveal className="section" id="classes">
      <div className="section-head">
        <span className="eyebrow">The Schedule</span>
        <h2>Find the right class</h2>
        <p>Ballet, tap, and more, from PreBallet for our youngest dancers up through Ballet III and Pointe.</p>
      </div>
      {days && !scheduleFailed && (
        <div className="view-toggle">
          <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}>Weekly Calendar</button>
          <button className={view === 'grid' ? 'active' : ''} onClick={() => setView('grid')}>Grid</button>
        </div>
      )}
      {scheduleFailed ? (
        <p style={{ fontSize: 14.5, color: '#b23838', textAlign: 'center', padding: '20px 0' }}>
          We couldn't load the class schedule just now. Please email Corrie at <a href="mailto:shineGHFC@gmail.com">shineGHFC@gmail.com</a> and she'll be glad to walk you through the current classes.
        </p>
      ) : days === null ? (
        <p style={{ color: 'var(--ink-soft)', textAlign: 'center', padding: '20px 0' }}>Loading the schedule…</p>
      ) : view === 'grid' ? (
        <div className="sched-grid-wrap">
          <table className="sched-grid">
            <thead>
              <tr>
                <th></th>
                {orderedDays.map((day) => <th key={day}>{day}</th>)}
              </tr>
            </thead>
            <tbody>
              {timeSlots.map((slot) => (
                <tr key={slot.sortKey}>
                  <td className="sched-grid-time">{slot.label}</td>
                  {orderedDays.map((day) => {
                    const classesHere = days[day].filter((c) => c.sortKey === slot.sortKey)
                    return (
                      <td key={day}>
                        {classesHere.map((c, i) => (
                          <div key={i} className={`sched-grid-cell ${c.full ? 'full' : ''}`}>
                            <div className="sgc-name">{c.name}</div>
                            {c.age && <div className="sgc-age">{c.age}</div>}
                            <div className="sgc-time">{c.time}</div>
                            {c.full && <div className="sgc-full">Waitlist</div>}
                          </div>
                        ))}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
      <div className="sched-days">
        {orderedDays.map((day) => (
          <div className="day-col" key={day}>
            <div className="day-head">{day}</div>
            <div className="day-body">
              {days[day].map((c, i) => (
                <div className="class-row" key={i}>
                  <div className="cname">{c.name} {c.age && <span className="cage">· {c.age}</span>} {c.full && <span className="full-tag">Full — waitlist open</span>}</div>
                  {c.time && <div className="ctime">{c.time}</div>}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      )}
      {live && <span className="live-dot"><i /> Schedule is live — updates the moment a leader makes a change</span>}
      <p className="sched-note">Don't see a fit, or not sure where your dancer belongs? <a href="#register">Reach out</a> and we'll help you find the right class.</p>
    </Reveal>
  )
}

function Instructors() {
  const [team, setTeam] = useState(null)
  useEffect(() => {
    if (!supabase) { setTeam([]); return }
    ;(async () => {
      const { data } = await supabase.from('team_members').select('name, role, bio, photo_path').eq('active', true).order('sort_order')
      // No placeholder people. This used to fall back to a made-up team
      // ("Bio coming soon", "Coming soon") that every visitor saw for a
      // moment on every page load, and for good if the real team failed
      // to load. Nothing is shown until the real team arrives, and the
      // section is left out if there is no team to show.
      if (!data || !data.length) { setTeam([]); return }
      setTeam(data.map((m) => ({
        name: m.name,
        role: m.role || '',
        bio: m.bio || '',
        photo: m.photo_path ? supabase.storage.from(BUCKET).getPublicUrl(m.photo_path).data.publicUrl : null,
        initials: (m.name || '?').split(' ').map((w) => w[0]).join('').slice(0, 2),
      })))
    })()
  }, [])
  if (team && team.length === 0) return null
  const members = team || []
  return (
    <section className="instructors">
      <Reveal className="section" id="instructors">
        <div className="section-head">
          <span className="eyebrow">Our Team</span>
          <h2>The people your kids will love</h2>
          <p>The teacher at the front of the room matters more than anything else. Here's who your child will be dancing with each week.</p>
        </div>
        <div className="inst-grid">
          {members.map((t) => (
            <div className="inst-card" key={t.name + t.role}>
              {t.photo
                ? <img className="inst-photo" src={t.photo} alt={t.name} />
                : <div className="inst-photo">{t.initials}</div>}
              <h3>{t.name}</h3>
              <div className="inst-role">{t.role}</div>
              <p className="inst-bio">{t.bio}</p>
            </div>
          ))}
        </div>
      </Reveal>
    </section>
  )
}

// Donations go through Shine's own CCB form, not the church's general
// Pushpay page — per Corrie, the Pushpay page has no way to designate a
// gift to Shine specifically. (A GIVE_URL constant pointing at Pushpay
// used to sit here unused for exactly that reason; removed.)
const REGISTRATION_DONATION_URL = 'https://granadaheightsfriendschurch.ccbchurch.com/goto/forms/303/responses/new'

function Support() {
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', phone: '', message: '', website: '' })
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  async function submit() {
    setErr('')
    if (!form.name.trim()) { setErr('Please add your name.'); return }
    if (!form.email.trim() && !form.phone.trim()) { setErr('Please add an email or phone so we can reach you.'); return }
    if (form.email.trim() && !EMAIL_OK.test(form.email.trim())) { setErr('That email address doesn\'t look right. Please check it.'); return }
    if (form.website) { setDone(true); return }
    if (!supabase) { setErr('Not connected yet — please email shineGHFC@gmail.com directly.'); return }
    setBusy(true)
    const { error } = await supabase.from('volunteer_inquiries').insert({
      name: form.name.trim(), email: form.email.trim() || null,
      phone: form.phone.trim() || null, message: form.message.trim() || null,
    })
    setBusy(false)
    if (error) { console.error('Support: volunteer inquiry insert failed —', error); setErr('Something went wrong — please email shineGHFC@gmail.com.'); return }
    setDone(true)
  }
  return (
    <section className="support">
      <Reveal className="section">
        <div className="section-head" style={{ marginBottom: 28 }}>
          <span className="eyebrow">Support Shine</span>
          <h2>Keep the classes free</h2>
          <p>Shine is free for every family because people give their time and resources. If you feel led, you can give through Granada Heights Friends Church, or serve alongside us — we always welcome dance teachers, sign-in helpers, and volunteers.</p>
        </div>
        <div className="support-actions">
          <a href={REGISTRATION_DONATION_URL} target="_blank" rel="noreferrer" className="btn-primary">Donate to Shine</a>
          <button className="btn-outline" onClick={() => { setShowForm(true); setDone(false); setErr('') }}>Volunteer with us</button>
        </div>
      </Reveal>
      {showForm && (
        <div className="vol-overlay" onClick={() => setShowForm(false)}>
          <div className="vol-modal" onClick={(e) => e.stopPropagation()}>
            {done ? (
              <div style={{ textAlign: 'center', padding: '10px 4px' }}>
                <div style={{ fontSize: 40, marginBottom: 10 }}>🙌</div>
                <h3 style={{ marginBottom: 8 }}>Thank you, {form.name.split(' ')[0]}!</h3>
                <p style={{ color: 'var(--ink-soft)', fontSize: 15 }}>Corrie will reach out about serving with Shine.</p>
                <button className="btn-primary" style={{ marginTop: 18 }} onClick={() => setShowForm(false)}>Close</button>
              </div>
            ) : (
              <>
                <h3 style={{ marginBottom: 4 }}>Volunteer with Shine</h3>
                <p style={{ color: 'var(--ink-soft)', fontSize: 14, marginBottom: 18 }}>Tell us a little about you and Corrie will be in touch.</p>
                {err && <div className="vol-err">{err}</div>}
                <BotTrap value={form.website} onChange={set('website')} />
                <div className="vol-fg"><label htmlFor="fld-9">Your name</label><input id="fld-9" maxLength={160} value={form.name} onChange={set('name')} placeholder="Name" /></div>
                <div className="vol-fg"><label htmlFor="fld-10">Email</label><input id="fld-10" type="email" maxLength={254} value={form.email} onChange={set('email')} placeholder="you@email.com" /></div>
                <div className="vol-fg"><label htmlFor="fld-11">Phone</label><input id="fld-11" type="tel" maxLength={40} value={form.phone} onChange={set('phone')} placeholder="(000) 000-0000" /></div>
                <div className="vol-fg"><label htmlFor="fld-12">How would you like to help? (optional)</label><textarea id="fld-12" maxLength={4000} value={form.message} onChange={set('message')} rows={3} placeholder="Greeter, Class Helper, Unlock on Monday, etc." /></div>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 6 }}>
                  <button className="btn-outline" onClick={() => setShowForm(false)}>Cancel</button>
                  <button className="btn-primary" onClick={submit} disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

// Parent testimonials — renders ONLY when real quotes exist in the database.
function Testimonials() {
  const [quotes, setQuotes] = useState([])
  useEffect(() => {
    if (!supabase) return
    ;(async () => {
      const { data } = await supabase.from('testimonials').select('quote, attribution').eq('active', true)
      setQuotes(data || [])
    })()
  }, [])
  if (!quotes.length) return null
  return (
    <section className="testimonials-wrap">
      <Reveal className="section">
        <div className="section-head">
          <span className="eyebrow">From Our Families</span>
          <h2>What families say</h2>
        </div>
        <div className="quote-grid">
          {quotes.map((q, i) => (
            <blockquote className="quote-card" key={i}>
              <p>"{q.quote}"</p>
              {q.attribution && <footer>— {q.attribution}</footer>}
            </blockquote>
          ))}
        </div>
      </Reveal>
    </section>
  )
}

// ---- Photos --------------------------------------------------------------
// Corrie uploads photos in the admin tool (Photos screen). Release-cleared
// photos only. The home page shows a short "highlights" strip; the full set
// lives on its own page at /gallery.
//
// The admin tool keeps three copies of each photo under the same file name:
// the original (gallery/), a small one for grids (gallery-thumb/) and a
// larger one shown on click (gallery-large/). A photo that has not been
// optimized yet falls back to its original.
//
// Corrie's choices live in the gallery_photos table (migration 45). A photo
// with no row there is shown in the gallery and is not a highlight. If the
// table cannot be read, every photo is simply shown.
const HIGHLIGHT_FALLBACK = 10 // how many photos the strip shows when none are picked

function useGalleryPhotos() {
  const [photos, setPhotos] = useState(null) // null = still loading
  useEffect(() => {
    if (!supabase) { setPhotos([]); return }
    let alive = true
    ;(async () => {
      try {
        const store = supabase.storage.from(BUCKET)
        const names = async (folder) => {
          const { data } = await store.list(folder, { limit: 500 })
          return (data || []).map((f) => f.name).filter((n) => n !== '.emptyFolderPlaceholder')
        }
        const [orig, thumbs, larges, choices] = await Promise.all([
          names('gallery'), names('gallery-thumb'), names('gallery-large'),
          supabase.from('gallery_photos').select('name, show_in_gallery, featured, sort_order'),
        ])
        const url = (folder, n) => store.getPublicUrl(folder + '/' + n).data.publicUrl
        const t = new Set(thumbs), l = new Set(larges)
        const pick = new Map((choices.data || []).map((r) => [r.name, r]))
        const list = orig.map((n) => {
          const c = pick.get(n)
          return {
            name: n,
            thumb: t.has(n) ? url('gallery-thumb', n) : url('gallery', n),
            large: l.has(n) ? url('gallery-large', n) : url('gallery', n),
            show: !c || c.show_in_gallery !== false,
            featured: !!c && c.featured === true,
            sort: c ? (c.sort_order || 0) : 0,
          }
        }).filter((ph) => ph.show)
        list.sort((x, y) => x.sort - y.sort || x.name.localeCompare(y.name))
        if (alive) setPhotos(list)
      } catch (e) {
        console.error('Gallery: could not load photos —', e)
        if (alive) setPhotos([])
      }
    })()
    return () => { alive = false }
  }, [])
  return photos
}

// Full-screen viewer for one photo out of a list. Arrow keys and Esc work.
function Lightbox({ photos, index, setIndex }) {
  const count = photos.length
  const isOpen = index !== null
  const box = useRef(null)
  const closeBtn = useRef(null)
  useEffect(() => {
    if (!isOpen) return
    function onKey(e) {
      if (e.key === 'Escape') setIndex(null)
      else if (e.key === 'ArrowRight') setIndex((i) => (i + 1) % count)
      else if (e.key === 'ArrowLeft') setIndex((i) => (i - 1 + count) % count)
      else if (e.key === 'Tab' && box.current) {
        // Keep the Tab key inside the viewer while it is open.
        const btns = Array.from(box.current.querySelectorAll('button'))
        if (!btns.length) return
        e.preventDefault()
        const at = btns.indexOf(document.activeElement)
        btns[(at + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, count, setIndex])
  // While open: stop the page behind from scrolling, put the keyboard on the
  // Close button, and hand it back to the photo that was clicked on closing.
  useEffect(() => {
    if (!isOpen) return
    const opener = document.activeElement
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    if (closeBtn.current) closeBtn.current.focus()
    return () => {
      document.body.style.overflow = before
      if (opener && opener.focus) opener.focus()
    }
  }, [isOpen])
  if (!isOpen || !photos[index]) return null
  const step = (e, d) => { e.stopPropagation(); setIndex((i) => (i + d + count) % count) }
  // Rendered straight into <body> so no animated parent can clip it.
  return createPortal(
    <div className="lightbox" ref={box} role="dialog" aria-modal="true" aria-label={`Photo ${index + 1} of ${count}`} onClick={() => setIndex(null)}>
      <button type="button" ref={closeBtn} className="lightbox-btn lightbox-close" aria-label="Close" onClick={() => setIndex(null)}>×</button>
      {count > 1 && <button type="button" className="lightbox-btn lightbox-prev" aria-label="Previous photo" onClick={(e) => step(e, -1)}>‹</button>}
      <img key={photos[index].large} src={photos[index].large} alt="Shine Dance Studio" onClick={(e) => e.stopPropagation()} />
      {count > 1 && <button type="button" className="lightbox-btn lightbox-next" aria-label="Next photo" onClick={(e) => step(e, 1)}>›</button>}
    </div>,
    document.body
  )
}

// Home page: a slideshow of highlights, one photo at a time. Each photo
// stays fully visible for a few seconds, then cross-fades into the next, and
// it loops. Arrows, dots and swiping on a phone move it by hand. It shows
// the photos Corrie ticked "Main page highlight"; until she picks any, the
// first few.
//
// It pauses while someone points at it or uses the keyboard on it, while a
// photo is open large, while it is off screen, and while the browser tab is
// in the background. The Pause button stops it for good, and it starts
// paused for visitors whose device asks for less motion.
//
// Data: it uses the large copy of each photo (about 220 KB) so one photo
// filling the frame looks sharp. Nothing loads until the slideshow is
// nearly on screen, and then only the photo showing plus the next one, so
// photos are only downloaded as they come up.
// Corrie sets these in the admin (Photos, "Slideshow timing", migration 47):
// 3 to 6 seconds per photo, 0.5 to 2 seconds of fade. These are the
// defaults, used until the setting loads or if it cannot be read.
const SLIDE_SHOW_DEFAULT = 4.5
const SLIDE_FADE_DEFAULT = 1.8
const clampNum = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d }
function prefersLessMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

function Highlights() {
  const all = useGalleryPhotos()
  const [open, setOpen] = useState(null)
  const shown = all || []
  const featured = shown.filter((ph) => ph.featured)
  const reel = featured.length ? featured : shown.slice(0, HIGHLIGHT_FALLBACK)
  const n = reel.length

  const [timing, setTiming] = useState({ show: SLIDE_SHOW_DEFAULT * 1000, fade: SLIDE_FADE_DEFAULT * 1000 })
  useEffect(() => {
    if (!supabase) return
    let alive = true
    supabase.from('gallery_settings').select('show_seconds, fade_seconds').eq('id', 1).maybeSingle().then(({ data }) => {
      if (!alive || !data) return
      setTiming({
        show: clampNum(data.show_seconds, 3, 6, SLIDE_SHOW_DEFAULT) * 1000,
        fade: clampNum(data.fade_seconds, 0.5, 2, SLIDE_FADE_DEFAULT) * 1000,
      })
    }, () => {})
    return () => { alive = false }
  }, [])
  const SLIDE_SHOW_MS = timing.show
  const SLIDE_FADE_MS = timing.fade

  const [idx, setIdx] = useState(0)
  const [prev, setPrev] = useState(null) // the photo fading out
  const cur = n ? idx % n : 0
  const [lessMotion] = useState(prefersLessMotion)
  const [playing, setPlaying] = useState(() => !prefersLessMotion())
  const [seen, setSeen] = useState(false) // has the slideshow come near the screen yet
  const frame = useRef(null)
  const hold = useRef({ hover: false, focus: false, onScreen: false, wasHeld: false })
  const touchX = useRef(null)
  const openRef = useRef(open)
  openRef.current = open

  const show = (to) => {
    if (!n) return
    const k = ((to % n) + n) % n
    if (k === cur) return
    setPrev(cur)
    setIdx(k)
  }

  // Load nothing until the slideshow is close to the screen, and know when
  // it is actually visible so it never moves while nobody can see it.
  useEffect(() => {
    const el = frame.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); hold.current.onScreen = true; return }
    const near = new IntersectionObserver(([e]) => { if (e.isIntersecting) setSeen(true) }, { rootMargin: '400px 0px' })
    const vis = new IntersectionObserver(([e]) => { hold.current.onScreen = e.isIntersecting }, { threshold: 0.5 })
    near.observe(el); vis.observe(el)
    return () => { near.disconnect(); vis.disconnect() }
  }, [n])

  // The clock. Restarts whenever the photo changes, so moving it by hand
  // always gives the new photo its full time.
  useEffect(() => {
    if (!playing || n < 2 || !seen) return
    let t
    const wait = (ms) => {
      t = setTimeout(() => {
        const h = hold.current
        const held = h.hover || h.focus || !h.onScreen || openRef.current !== null || (typeof document !== 'undefined' && document.hidden)
        if (held) { h.wasHeld = true; wait(500); return }
        if (h.wasHeld) { h.wasHeld = false; wait(SLIDE_SHOW_MS); return } // full time again after a pause
        show(cur + 1)
      }, ms)
    }
    wait(SLIDE_SHOW_MS + (lessMotion ? 0 : SLIDE_FADE_MS))
    return () => clearTimeout(t)
  }, [playing, n, cur, seen, SLIDE_SHOW_MS, SLIDE_FADE_MS])

  const near = (i) => i === cur || i === prev || i === (cur + 1) % n

  return (
    <Reveal className="section" id="gallery">
      <div className="section-head">
        <span className="eyebrow">In the Studio</span>
        <h2>See the joy</h2>
        <p>Photos from our classes and recitals.{all !== null && shown.length === 0 && ' (More coming soon!)'}</p>
      </div>
      {all === null ? (
        <div className="reel-loading" aria-hidden="true" />
      ) : n === 0 ? (
        <div className="gallery-grid">
          {[0, 1, 2, 3, 4].map((i) => <figure key={i}><span>Photo coming soon</span></figure>)}
        </div>
      ) : (
        <>
          <div
            className={`slideshow${lessMotion ? ' no-fade' : ''}`}
            ref={frame}
            role="region"
            aria-roledescription="slideshow"
            aria-label="Photo highlights"
            onMouseEnter={() => { hold.current.hover = true }}
            onMouseLeave={() => { hold.current.hover = false }}
            onFocus={() => { hold.current.focus = true }}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) hold.current.focus = false }}
            onTouchStart={(e) => { touchX.current = e.touches[0].clientX }}
            onTouchEnd={(e) => {
              if (touchX.current === null) return
              const dx = e.changedTouches[0].clientX - touchX.current
              touchX.current = null
              if (Math.abs(dx) > 40) show(cur + (dx < 0 ? 1 : -1))
            }}
          >
            {seen && reel.map((ph, i) => near(i) ? (
              <div key={ph.name} className={`slide${i === cur ? ' on' : ''}`} style={lessMotion ? undefined : { transitionDuration: SLIDE_FADE_MS + 'ms' }} aria-hidden={i !== cur}>
                <div className="slide-bg" style={{ backgroundImage: `url("${ph.large}")` }} />
                <button type="button" className="slide-open" onClick={() => setOpen(i)} tabIndex={i === cur ? 0 : -1} aria-label={`View photo ${i + 1} of ${n} larger`}>
                  <img src={ph.large} alt="Shine Dance Studio" decoding="async" />
                </button>
              </div>
            ) : null)}
            {n > 1 && (
              <>
                <button type="button" className="slide-btn slide-prev" aria-label="Previous photo" onClick={() => show(cur - 1)}>‹</button>
                <button type="button" className="slide-btn slide-next" aria-label="Next photo" onClick={() => show(cur + 1)}>›</button>
              </>
            )}
          </div>
          {n > 1 && (
            <div className="slide-dots">
              {reel.map((ph, i) => (
                <button key={ph.name} type="button" className={i === cur ? 'on' : ''} aria-label={`Show photo ${i + 1} of ${n}`} aria-current={i === cur ? 'true' : undefined} onClick={() => show(i)} />
              ))}
            </div>
          )}
          <div className="reel-more">
            {n > 1 && (
              <button type="button" className="reel-play" onClick={() => setPlaying((p) => !p)} aria-pressed={!playing} aria-label={playing ? 'Pause the slideshow' : 'Play the slideshow'}>
                {playing ? '❚❚ Pause' : '▶ Play'}
              </button>
            )}
            <a href="/gallery" className="btn-outline">See all {shown.length} photos</a>
          </div>
          <Lightbox photos={reel} index={open} setIndex={setOpen} />
        </>
      )}
    </Reveal>
  )
}

// /gallery — every photo Corrie has not hidden, in a grid.
function GalleryPage() {
  const photos = useGalleryPhotos()
  const [open, setOpen] = useState(null)
  useEffect(() => {
    const before = document.title
    document.title = 'Photo Gallery | Shine Dance Studio'
    return () => { document.title = before }
  }, [])
  return (
    <>
      <Nav alwaysSolid />
      <div className="gallery-page">
        <div className="gallery-page-in">
          <a href="/" className="policies-back">← Back to Shine</a>
          <span className="eyebrow">In the Studio</span>
          <h1>Photo gallery</h1>
          {photos === null ? (
            <p className="policies-loading">Loading…</p>
          ) : photos.length === 0 ? (
            <p className="policies-loading">Photos are coming soon. Please check back!</p>
          ) : (
            <>
              <p className="gallery-page-hint">Tap any photo to see it larger.</p>
              <div className="gallery-grid">
                {photos.map((ph, i) => (
                  <figure className="has-img" key={ph.name}>
                    <button type="button" className="gallery-open" onClick={() => setOpen(i)} aria-label={`View photo ${i + 1} of ${photos.length} larger`}>
                      <img src={ph.thumb} alt="Shine Dance Studio" loading="lazy" decoding="async" />
                    </button>
                  </figure>
                ))}
              </div>
              <Lightbox photos={photos} index={open} setIndex={setOpen} />
            </>
          )}
        </div>
      </div>
      <Footer />
    </>
  )
}

const BLANK_FORM = {
  is_returning: '', // '' | 'new' | 'returning'
  parent_first_name: '', parent_last_name: '', email: '', phone: '',
  student_first_name: '', student_last_name: '', student_grade: '', student_age: '', student_birthday: '',
  secondary_parent_name: '', secondary_parent_email: '', secondary_parent_phone: '',
  tertiary_parent_name: '', tertiary_parent_email: '', tertiary_parent_phone: '',
  emergency_contact_name: '', emergency_contact_relationship: '', emergency_contact_phone: '',
  interested_classes: [], not_sure: false,
  heard_about: '', heard_about_other: '',
  meeting_aug28: false, meeting_sep3: false, meeting_acknowledged: false,
  donation_model_acknowledged: false,
  wants_donation: false,
  waiver: false,
}
const HEARD_ABOUT_OPTIONS = [
  'Friend or family referral',
  'Church bulletin or announcement',
  'Social media',
  'Website / online search',
  'Saw a Shine performance',
  'Other',
]

function Register() {
  const sc = useSiteContent({
    registration_intro: 'Fill this out to sign up or to be added to a waiting list, and Corrie will reach out with your dancer\u2019s class details. It takes about five minutes.',
    meeting_aug28_label: 'Friday, August 28th, 6:00–7:00pm (Lindley Hall)',
    meeting_sep3_label: 'Wednesday, September 2nd, 7:00–8:00pm (Joy Hall)',
    not_sure_label: 'I\u2019m not sure — please contact me to help pick the right class.',
    class_select_label: 'Please select your class(es) for enrollment.',
    // Switches on Admin > Site Content. Anything but an explicit "no"
    // means yes, which is how the site has always behaved.
    registration_open: 'yes',
    meetings_required: 'yes',
    registration_closed_message: 'Registration is closed right now. Use "Just have questions?" at the top of the page to leave your details, and we will be in touch when it opens again.',
  })
  const regOpen = String(sc.registration_open).trim().toLowerCase() !== 'no'
  const meetingsRequired = String(sc.meetings_required).trim().toLowerCase() !== 'no'
  const [website, setWebsite] = useState('') // bot trap, see BotTrap
  const [form, setForm] = useState(BLANK_FORM)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [err, setErr] = useState('')
  const [liveClasses, setLiveClasses] = useState(null)
  const [classesLoadFailed, setClassesLoadFailed] = useState(false)

  const [outcomes, setOutcomes] = useState([]) // per-class result shown on confirmation

  useEffect(() => {
    if (!supabase) { setClassesLoadFailed(true); return }
    ;(async () => {
      const [{ data: rawCls }, { data: counts }] = await Promise.all([
        supabase.from('classes').select('id, name, level, capacity, day_of_week, start_time, end_time, min_age, max_age, season').eq('active', true).order('name'),
        supabase.rpc('class_enrollment_counts'),
      ])
      if (!rawCls || !rawCls.length) { setClassesLoadFailed(true); return }
      // Same rule as the schedule above: only the newest season, so a class
      // left active from last year can never be picked on the form.
      const regSeasons = [...new Set(rawCls.map((c) => c.season || ''))].sort().reverse()
      const cls = regSeasons.length > 1 ? rawCls.filter((c) => (c.season || '') === regSeasons[0]) : rawCls
      const map = {}
      for (const r of counts || []) map[r.class_id] = Number(r.enrolled)
      const withDetails = cls.map((c) => {
        const ageRange = (c.min_age || c.max_age) ? `Ages ${c.min_age || 0}${c.max_age ? `–${c.max_age}` : '+'}` : ''
        const when = [c.day_of_week, c.start_time ? `${c.start_time}${c.end_time ? `–${c.end_time}` : ''}` : ''].filter(Boolean).join(' ')
        return {
          id: c.id, name: c.name, level: c.level, when, ageRange, capacity: c.capacity,
          day_of_week: c.day_of_week,
          full: !!(c.capacity && (map[c.id] || 0) >= c.capacity),
        }
      })
      // Sort by name first, then by day of week — the fix for "classes
      // aren't in any particular order" on the registration form. Same day
      // ordering convention (DAY_ORDER) used elsewhere on this site.
      withDetails.sort((a, b) => {
        const byName = a.name.localeCompare(b.name)
        if (byName !== 0) return byName
        return DAY_ORDER.indexOf(a.day_of_week) - DAY_ORDER.indexOf(b.day_of_week)
      })
      setLiveClasses(withDetails)
    })()
  }, [])

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  // Scrolls to and briefly highlights the field a validation error refers
  // to, so "Please add your first name" doesn't leave someone hunting
  // through a long form to find which box that means. Matched to a DOM id
  // on that field's wrapper (id="field-KEY"), not a ref registry — much
  // less invasive to wire up across this many fields.
  const [highlight, setHighlight] = useState('')
  function focusField(key) {
    setHighlight(key)
    const el = document.getElementById(`field-${key}`)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  // Keyed by class ID, not name. Two classes can have the same or very
  // similar names (this happened in practice — two separate "Monday
  // Ballet III" entries), and matching by name meant a duplicate-named
  // class could visually select alongside the one actually clicked, or a
  // student could get logged as interested in one and enrolled in the
  // other. IDs are always unique, so this can't happen once fixed.
  function toggleClass(id) {
    setForm((f) => ({
      ...f,
      interested_classes: f.interested_classes.includes(id)
        ? f.interested_classes.filter((c) => c !== id)
        : [...f.interested_classes, id],
    }))
  }

  async function submit() {
    setErr('')
    if (!form.is_returning) { setErr('Please let us know if your dancer is new to Shine or returning.'); focusField('is_returning'); return }
    if (!form.parent_first_name.trim()) { setErr('Please add your first name.'); focusField('parent_first_name'); return }
    if (!form.parent_last_name.trim()) { setErr('Please add your last name.'); focusField('parent_last_name'); return }
    if (!form.email.trim()) { setErr('Please add your email address.'); focusField('email'); return }
    if (!EMAIL_OK.test(form.email.trim())) { setErr('That email address doesn\'t look right. Please check it, since your confirmation is sent there.'); focusField('email'); return }
    for (const k of ['secondary_parent_email', 'tertiary_parent_email']) {
      if (form[k].trim() && !EMAIL_OK.test(form[k].trim())) { setErr('One of the additional email addresses doesn\'t look right. Please check it, or leave it blank.'); return }
    }
    if (!form.phone.trim()) { setErr('Please add your phone number.'); focusField('phone'); return }
    if (!form.student_first_name.trim()) { setErr('Please add your dancer\'s first name.'); focusField('student_first_name'); return }
    if (!form.student_last_name.trim()) { setErr('Please add your dancer\'s last name.'); focusField('student_last_name'); return }
    if (!form.student_grade.trim()) { setErr('Please add your dancer\'s grade.'); focusField('student_grade'); return }
    if (!form.student_age.trim()) { setErr('Please add your dancer\'s age.'); focusField('student_age'); return }
    if (!form.student_birthday) { setErr('Please add your dancer\'s birthday.'); focusField('student_birthday'); return }
    if (!form.emergency_contact_name.trim()) { setErr('Please add an emergency contact name.'); focusField('emergency_contact_name'); return }
    if (!form.emergency_contact_relationship.trim()) { setErr('Please add the emergency contact\'s relationship to your dancer.'); focusField('emergency_contact_relationship'); return }
    if (!form.emergency_contact_phone.trim()) { setErr('Please add an emergency contact phone number.'); focusField('emergency_contact_phone'); return }
    if (!form.interested_classes.length && !form.not_sure) { setErr('Please select at least one class, or check "I\'m not sure — please contact me."'); focusField('interested_classes'); return }
    if (!form.heard_about) { setErr('Please let us know how you heard about us.'); focusField('heard_about'); return }
    if (form.heard_about === 'Other' && !form.heard_about_other.trim()) { setErr('Please tell us a bit more in the "how did you hear about us" box.'); focusField('heard_about'); return }
    if (meetingsRequired && !form.meeting_aug28 && !form.meeting_sep3) { setErr('Please select at least one Mandatory Parent Meeting date you plan to attend.'); focusField('meeting'); return }
    if (meetingsRequired && !form.meeting_acknowledged) { setErr('Please confirm you understand enrollment isn\'t complete until a parent meeting is attended.'); focusField('meeting_acknowledged'); return }
    if (!form.donation_model_acknowledged) { setErr('Please check the box confirming you understand Shine is run by volunteers and donations.'); focusField('donation_model_acknowledged'); return }
    if (!form.waiver) { setErr('Please check the permission box to continue.'); focusField('waiver'); return }
    if (!supabase) { setErr('Registration isn\'t connected yet. Please email Corrie at shineGHFC@gmail.com and she\'ll get you set up.'); return }
    setBusy(true)

    // The database does the whole registration in ONE step
    // (register_student, migration 43): every check, the live seat count,
    // and saving the family, student, enrollments and log together. Doing
    // it there, one family at a time, is what stops several families from
    // all being enrolled in a class's last spot, and means a failure
    // halfway saves nothing at all instead of half a registration. Nothing
    // is decided in the browser any more.
    const heardAbout = form.heard_about === 'Other'
      ? `Other: ${form.heard_about_other.trim()}`
      : form.heard_about
    const { data: result, error: rpcErr } = await supabase.rpc('register_student', {
      p: {
        parent_first_name: form.parent_first_name.trim(),
        parent_last_name: form.parent_last_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        student_first_name: form.student_first_name.trim(),
        student_last_name: form.student_last_name.trim(),
        student_grade: form.student_grade.trim(),
        student_age: form.student_age.trim(),
        student_birthday: form.student_birthday || '',
        secondary_parent_name: form.secondary_parent_name.trim(),
        secondary_parent_email: form.secondary_parent_email.trim(),
        secondary_parent_phone: form.secondary_parent_phone.trim(),
        tertiary_parent_name: form.tertiary_parent_name.trim(),
        tertiary_parent_email: form.tertiary_parent_email.trim(),
        tertiary_parent_phone: form.tertiary_parent_phone.trim(),
        emergency_contact_name: form.emergency_contact_name.trim(),
        emergency_contact_relationship: form.emergency_contact_relationship.trim(),
        emergency_contact_phone: form.emergency_contact_phone.trim(),
        heard_about: heardAbout || '',
        is_returning: form.is_returning === 'returning',
        meeting_aug28: meetingsRequired && !!form.meeting_aug28,
        meeting_sep3: meetingsRequired && !!form.meeting_sep3,
        wants_donation: !!form.wants_donation,
        not_sure: !!form.not_sure,
        class_ids: form.not_sure ? [] : form.interested_classes,
        website,
      },
    })
    if (rpcErr || !result) {
      console.error('Registration: register_student failed —', rpcErr)
      setErr('Something went wrong saving your registration, and your dancer was NOT added. Please try again, or email Corrie directly at shineGHFC@gmail.com so she can add your dancer by hand. Sorry for the hassle!')
      setBusy(false)
      return
    }
    if (!result.ok) {
      setErr(result.code === 'closed'
        ? 'Registration is closed right now. Please email Corrie at shineGHFC@gmail.com with any questions.'
        : 'Please check your name, email and phone number, then try again.')
      setBusy(false)
      return
    }
    const results = (result.outcomes || []).map((o) => ({ name: o.name, when: o.when, status: o.status }))

    // The two registration emails (alert to Corrie, confirmation to the
    // parent). The page sends only the registration's id; the email
    // function reads everything else from the database. Deliberately last
    // and never shown as an error: the registration is already saved, and
    // email trouble must never cost a family their spot.
    if (result.registration_id) {
      try {
        const emailRes = await fetch('/.netlify/functions/notify-registration', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ registration_id: result.registration_id }),
        })
        if (!emailRes.ok) {
          let detail = ''
          try { detail = (await emailRes.json())?.error || '' } catch { /* body wasn't JSON */ }
          console.error(`Registration: notify-registration reported failure (HTTP ${emailRes.status}) —`, detail || '(no error detail returned)')
        }
      } catch (e) {
        console.error('Registration: could not reach notify-registration at all (network/connection failure) —', e)
      }
    }

    setOutcomes(results)
    setBusy(false)
    setDone(true)
  }

  return (
    <section className="register" id="register">
      <div className="section">
        <div>
          <span className="eyebrow">Registration</span>
          <h2>Ready to join us?</h2>
          <p className="lead">{sc.registration_intro}</p>
          <ul className="reg-perks">
            <li><span className="dot">✓</span> Completely free — always</li>
            <li><span className="dot">✓</span> No dance experience required</li>
            <li><span className="dot">✓</span> A safe, encouraging environment</li>
            <li><span className="dot">✓</span> Every age and level welcome</li>
          </ul>
        </div>
        <div className="form-card">
          {done ? (
            <div className="form-ok">
              <div className="big">{outcomes.length > 0 && outcomes.every((o) => o.status === 'waitlist') ? '⏳' : '🎉'}</div>
              <h3>{outcomes.length > 0 && outcomes.every((o) => o.status === 'waitlist') ? "You're on the waitlist" : outcomes.length > 0 ? "You're in!" : 'Registration received!'}</h3>
              <p>Thanks, {form.parent_first_name}! Here's where {form.student_first_name} landed:</p>
              {outcomes.length > 0 ? (
                <div className="outcome-list">
                  {outcomes.map((o, i) => (
                    <div key={i} className={`outcome-row ${o.status}`}>
                      <span className="outcome-name"><strong>{o.name}</strong>{o.when && <span className="outcome-when"> · {o.when}</span>}</span>
                      <span className={`pill ${o.status === 'enrolled' ? 'enrolled' : o.status === 'error' ? 'danger' : 'waitlist'}`}>
                        {o.status === 'enrolled' ? "You're enrolled!" : o.status === 'error' ? "Couldn't save — Corrie will follow up" : 'Waitlisted — full'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ fontSize: 14.5, color: 'var(--ink-soft)' }}>Corrie will follow up to help pick the right class for {form.student_first_name}.</p>
              )}
              <p style={{ fontSize: 13.5, color: 'var(--ink-soft)', marginTop: 14 }}>{meetingsRequired ? "Remember: enrollment isn't complete until a parent attends one of the two meeting dates. A confirmation email is on its way with the details." : 'A confirmation email is on its way with the details.'}</p>
              {form.wants_donation && (
                <div className="donate-cta">
                  <p style={{ fontSize: 14.5, marginBottom: 10 }}>You noted you'd like to make a $100 registration donation — thank you! You can complete that here whenever's convenient:</p>
                  <a href={REGISTRATION_DONATION_URL} target="_blank" rel="noreferrer" className="btn-primary">Complete registration donation</a>
                </div>
              )}
              <button
                className="btn-primary"
                style={{ marginTop: 18 }}
                onClick={() => {
                  // A full reload, not just a state reset. liveClasses (and
                  // its "Full" status) is only fetched once when this page
                  // first loads — resetting form state alone would leave
                  // the class list showing capacity numbers from before the
                  // registration that was just submitted, which is exactly
                  // what let a second person register into an already-full
                  // class. Reloading guarantees fresh capacity data.
                  window.location.hash = 'register'
                  window.location.reload()
                }}
              >
                Register another student
              </button>
            </div>
          ) : !regOpen ? (
            <div>
              <h3>Registration is closed</h3>
              <PolicyBody text={sc.registration_closed_message} />
              <p className="form-note">Questions? Email Corrie Villa at shineGHFC@gmail.com.</p>
            </div>
          ) : (
            <>
              <BotTrap value={website} onChange={(e) => setWebsite(e.target.value)} />
              <h3>Register your dancer</h3>
              <p className="sub">Sign up or join the waiting list — we'll take it from there.</p>
              {err && <div className="form-err">{err}</div>}

              <p className="form-section-label">Is your dancer new to Shine, or returning?</p>
              <div id="field-is_returning" className={`class-check-list ${highlight === 'is_returning' ? 'field-flash' : ''}`} style={{ display: 'flex', gap: 0 }}>
                <label className="class-check-row" style={{ flex: 1 }}>
                  <input type="radio" name="is_returning" checked={form.is_returning === 'new'} onChange={() => setForm({ ...form, is_returning: 'new' })} />
                  <span>New student</span>
                </label>
                <label className="class-check-row" style={{ flex: 1 }}>
                  <input type="radio" name="is_returning" checked={form.is_returning === 'returning'} onChange={() => setForm({ ...form, is_returning: 'returning' })} />
                  <span>Returning student</span>
                </label>
              </div>

              <p className="form-section-label">Parent / Guardian (Primary)</p>
              <div className="fg2">
                <div id="field-parent_first_name" className={`fg ${highlight === 'parent_first_name' ? 'field-flash' : ''}`}><label htmlFor="fld-13">First name *</label><input id="fld-13" type="text" maxLength={80} placeholder="First name" value={form.parent_first_name} onChange={set('parent_first_name')} required /></div>
                <div id="field-parent_last_name" className={`fg ${highlight === 'parent_last_name' ? 'field-flash' : ''}`}><label htmlFor="fld-14">Last name *</label><input id="fld-14" type="text" maxLength={80} placeholder="Last name" value={form.parent_last_name} onChange={set('parent_last_name')} required /></div>
              </div>
              <div className="fg2">
                <div id="field-email" className={`fg ${highlight === 'email' ? 'field-flash' : ''}`}><label htmlFor="fld-15">Email *</label><input id="fld-15" type="email" maxLength={254} placeholder="you@email.com" value={form.email} onChange={set('email')} required /></div>
                <div id="field-phone" className={`fg ${highlight === 'phone' ? 'field-flash' : ''}`}><label htmlFor="fld-16">Phone *</label><input id="fld-16" type="tel" maxLength={40} placeholder="(000) 000-0000" value={form.phone} onChange={set('phone')} required /></div>
              </div>

              <p className="form-section-label">Parent / Guardian (Secondary — optional)</p>
              <div className="fg">
                <label htmlFor="fld-17">Name</label>
                <input id="fld-17" type="text" maxLength={160} placeholder="Optional" value={form.secondary_parent_name} onChange={set('secondary_parent_name')} />
              </div>
              <div className="fg2">
                <div className="fg"><label htmlFor="fld-18">Email</label><input id="fld-18" type="email" maxLength={254} placeholder="Optional" value={form.secondary_parent_email} onChange={set('secondary_parent_email')} /></div>
                <div className="fg"><label htmlFor="fld-19">Phone</label><input id="fld-19" type="tel" maxLength={40} placeholder="Optional" value={form.secondary_parent_phone} onChange={set('secondary_parent_phone')} /></div>
              </div>

              <p className="form-section-label">Additional Family Member / Guardian (optional)</p>
              <p style={{ fontSize: 12.5, color: 'var(--ink-soft)', marginTop: -6, marginBottom: 10 }}>For a grandparent or other caregiver who should also be kept in the loop.</p>
              <div className="fg">
                <label htmlFor="fld-20">Name</label>
                <input id="fld-20" type="text" maxLength={160} placeholder="Optional" value={form.tertiary_parent_name} onChange={set('tertiary_parent_name')} />
              </div>
              <div className="fg2">
                <div className="fg"><label htmlFor="fld-21">Email</label><input id="fld-21" type="email" maxLength={254} placeholder="Optional" value={form.tertiary_parent_email} onChange={set('tertiary_parent_email')} /></div>
                <div className="fg"><label htmlFor="fld-22">Phone</label><input id="fld-22" type="tel" maxLength={40} placeholder="Optional" value={form.tertiary_parent_phone} onChange={set('tertiary_parent_phone')} /></div>
              </div>

              <p className="form-section-label">Emergency Contact (other than a parent)</p>
              <div className="fg2">
                <div id="field-emergency_contact_name" className={`fg ${highlight === 'emergency_contact_name' ? 'field-flash' : ''}`}><label htmlFor="fld-23">Name *</label><input id="fld-23" type="text" maxLength={160} value={form.emergency_contact_name} onChange={set('emergency_contact_name')} required /></div>
                <div id="field-emergency_contact_relationship" className={`fg ${highlight === 'emergency_contact_relationship' ? 'field-flash' : ''}`}><label htmlFor="fld-24">Relationship *</label><input id="fld-24" type="text" maxLength={80} placeholder="e.g. Grandparent, neighbor" value={form.emergency_contact_relationship} onChange={set('emergency_contact_relationship')} required /></div>
              </div>
              <div id="field-emergency_contact_phone" className={`fg ${highlight === 'emergency_contact_phone' ? 'field-flash' : ''}`}>
                <label htmlFor="fld-25">Phone *</label>
                <input id="fld-25" type="tel" maxLength={40} value={form.emergency_contact_phone} onChange={set('emergency_contact_phone')} required />
              </div>

              <p className="form-section-label">Dancer</p>
              <div className="fg2">
                <div id="field-student_first_name" className={`fg ${highlight === 'student_first_name' ? 'field-flash' : ''}`}><label htmlFor="fld-26">First name *</label><input id="fld-26" type="text" maxLength={80} placeholder="First name" value={form.student_first_name} onChange={set('student_first_name')} required /></div>
                <div id="field-student_last_name" className={`fg ${highlight === 'student_last_name' ? 'field-flash' : ''}`}><label htmlFor="fld-27">Last name *</label><input id="fld-27" type="text" maxLength={80} placeholder="Last name" value={form.student_last_name} onChange={set('student_last_name')} required /></div>
              </div>
              <div className="fg2">
                <div id="field-student_grade" className={`fg ${highlight === 'student_grade' ? 'field-flash' : ''}`}><label htmlFor="fld-28">Grade *</label><input id="fld-28" type="text" maxLength={40} placeholder="e.g. 4th" value={form.student_grade} onChange={set('student_grade')} required /></div>
                <div id="field-student_age" className={`fg ${highlight === 'student_age' ? 'field-flash' : ''}`}><label htmlFor="fld-29">Age *</label><input id="fld-29" type="text" maxLength={20} placeholder="e.g. 8" value={form.student_age} onChange={set('student_age')} required /></div>
              </div>
              <div id="field-student_birthday" className={`fg ${highlight === 'student_birthday' ? 'field-flash' : ''}`}>
                <label htmlFor="fld-30">Student birthday *</label>
                <input id="fld-30" type="date" value={form.student_birthday} onChange={set('student_birthday')} required />
              </div>
              <div id="field-heard_about" className={`fg ${highlight === 'heard_about' ? 'field-flash' : ''}`}>
                <label htmlFor="fld-31">How did you hear about us? *</label>
                <select id="fld-31" value={form.heard_about} onChange={set('heard_about')} required>
                  <option value="">Select one…</option>
                  {HEARD_ABOUT_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
                {form.heard_about === 'Other' && (
                  <input type="text" style={{ marginTop: 8 }} placeholder="Please tell us more" value={form.heard_about_other} onChange={set('heard_about_other')} />
                )}
              </div>
              <div id="field-interested_classes" className={`fg ${highlight === 'interested_classes' ? 'field-flash' : ''}`}>
                <label>{sc.class_select_label} *</label>
                <div className="class-check-list">
                  {liveClasses ? (
                    liveClasses.map((c) => (
                      <label key={c.id} className="class-check-row">
                        <input type="checkbox" checked={form.interested_classes.includes(c.id)} onChange={() => toggleClass(c.id)} disabled={form.not_sure} />
                        <span>
                          <strong>{c.name}</strong>{c.level ? ` (${c.level})` : ''}{c.full && <span className="full-tag" style={{ marginLeft: 6 }}>Full — waitlist</span>}
                          <br /><span style={{ fontSize: 12.5, color: 'var(--ink-soft)' }}>{[c.when, c.ageRange].filter(Boolean).join(' · ')}</span>
                        </span>
                      </label>
                    ))
                  ) : classesLoadFailed ? (
                    // THE FIX: this used to show an interactive checkbox list
                    // keyed by hardcoded NAME strings as a fallback (that
                    // list has since been removed entirely). Since real submission matches classes by
                    // database ID (fixed a few rounds back specifically to
                    // stop duplicate-named classes from colliding), a
                    // checkbox checked against this fake list could never
                    // actually match a real class — it silently submitted as
                    // "Not sure yet," with no indication anything went wrong.
                    // Worse, this same fake list rendered during the NORMAL
                    // loading window too (not just genuine failures), so a
                    // parent who checked a box in the first moment a page
                    // loaded could watch their own selection silently
                    // uncheck itself once real data arrived. Now: nothing
                    // clickable is shown unless it can actually be submitted
                    // correctly.
                    <p style={{ fontSize: 13.5, color: '#b23838', padding: '4px 2px' }}>
                      We couldn't load the class list just now. Please check "I'm not sure" below, or email Corrie at shineGHFC@gmail.com so she can get your dancer signed up directly.
                    </p>
                  ) : (
                    <p style={{ fontSize: 13.5, color: 'var(--ink-soft)', padding: '4px 2px' }}>Loading classes…</p>
                  )}
                </div>
                <label className="check" style={{ marginTop: 10 }}>
                  <input
                    type="checkbox"
                    checked={form.not_sure}
                    onChange={(e) => setForm((f) => ({ ...f, not_sure: e.target.checked, interested_classes: e.target.checked ? [] : f.interested_classes }))}
                  />
                  <span>{sc.not_sure_label}</span>
                </label>
              </div>

              {meetingsRequired && (<>
              <p className="form-section-label">Mandatory Parent Meeting</p>
              <p style={{ fontSize: 13.5, color: 'var(--ink-soft)', marginBottom: 8 }}>I plan to attend the Mandatory Parent Meeting on:</p>
              <div id="field-meeting" className={highlight === 'meeting' ? 'field-flash' : ''}>
                <label className="check"><input type="checkbox" checked={form.meeting_aug28} onChange={set('meeting_aug28')} /><span>{sc.meeting_aug28_label}</span></label>
                {/* Field name "meeting_sep3" is a historical internal key — the
                    actual date/time shown to parents is sc.meeting_sep3_label,
                    edited via Admin → Site Content. Do not rename this field
                    to match the label; the label is what's meant to change. */}
                <label className="check"><input type="checkbox" checked={form.meeting_sep3} onChange={set('meeting_sep3')} /><span>{sc.meeting_sep3_label}</span></label>
              </div>
              <label id="field-meeting_acknowledged" className={`check ${highlight === 'meeting_acknowledged' ? 'field-flash' : ''}`}><input type="checkbox" checked={form.meeting_acknowledged} onChange={set('meeting_acknowledged')} /><span>I understand my student's enrollment with Shine is <strong>NOT complete</strong> until a parent or guardian attends one of the above meeting dates.</span></label>
              </>)}

              <p className="form-section-label">Registration Donation</p>
              <label id="field-donation_model_acknowledged" className={`check ${highlight === 'donation_model_acknowledged' ? 'field-flash' : ''}`}><input type="checkbox" checked={form.donation_model_acknowledged} onChange={set('donation_model_acknowledged')} required /><span>I understand Shine is run completely by volunteers and donations.</span></label>
              <label className="check"><input type="checkbox" checked={form.wants_donation} onChange={set('wants_donation')} /><span>I would like to make a registration donation (suggested amount: $100 per family).</span></label>

              <label id="field-waiver" className={`check ${highlight === 'waiver' ? 'field-flash' : ''}`} style={{ marginTop: 14 }}>
                <input type="checkbox" checked={form.waiver} onChange={set('waiver')} />
                <span>I understand this is a church ministry program and give permission for my child to participate.</span>
              </label>
              <button className="btn-primary" onClick={submit} disabled={busy}>{busy ? 'Sending…' : 'Submit registration'}</button>
              <p className="form-note">Questions? Email Corrie Villa at shineGHFC@gmail.com and she'll help you get started.</p>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
// What the Recital Tickets page should be doing right now, from the admin
// settings: 'hidden', 'coming_soon' or 'open'. Coming soon turns into open
// by itself once the optional go-live time has passed. Older settings rows
// (before the page status existed) fall back to the plain on/off switch,
// and to 'open' if neither is there, which is how the site first behaved.
function ticketsPageMode(settings) {
  if (!settings) return 'open'
  const mode = settings.page_mode || (settings.page_enabled === false ? 'hidden' : 'open')
  if (mode === 'coming_soon' && settings.opens_at && new Date(settings.opens_at) <= new Date()) return 'open'
  return mode
}

// Whether the Recital Tickets page is switched on in the admin. Null while
// loading (link hidden, so it never flashes on then off). If the setting
// can't be read at all, the link shows, which is how the site behaved
// before this switch existed.
function useTicketsPageEnabled() {
  const [on, setOn] = useState(null)
  useEffect(() => {
    if (!supabase) { setOn(false); return }
    let live = true
    loadRecitalSettings().then(({ data, error }) => {
      if (!live) return
      if (error) { console.error('Footer: could not read recital settings —', error); setOn(true); return }
      setOn(ticketsPageMode(data) !== 'hidden')
    })
    return () => { live = false }
  }, [])
  return on
}

function Footer() {
  const ticketsOn = useTicketsPageEnabled()
  return (
    <footer>
      <div className="foot-in">
        <div className="foot-col">
          <div className="logo">Shine<span style={{ color: 'var(--brass)' }}>.</span></div>
          <p>A free dance ministry of<br />Granada Heights Friends Church.</p>
        </div>
        <div className="foot-col">
          <h4>Visit</h4>
          <p>Granada Heights Friends Church<br />11818 La Mirada Blvd.<br />La Mirada, CA 90638</p>
        </div>
        <div className="foot-col">
          <h4>Connect</h4>
          <a href="mailto:shineGHFC@gmail.com">shineGHFC@gmail.com</a>
          <a href="tel:5629437255">562.943.7255</a>
          <a href="https://www.ghfc.org" target="_blank" rel="noreferrer">www.ghfc.org</a>
        </div>
        <div className="foot-col">
          <h4>Get started</h4>
          <a href="/#register">Register a dancer</a>
          <a href="/#classes">View classes</a>
          <a href="/policies">Policies &amp; Forms</a>
          {ticketsOn && <a href="/tickets">Recital Tickets</a>}
          <a href={REGISTRATION_DONATION_URL} target="_blank" rel="noreferrer">Donate to Shine</a>
          {/* "Give through GHFC (general)" link removed per Corrie/Julieanne
              feedback — the church's general giving page currently has no
              way to designate a gift to Shine specifically, so the link was
              confusing rather than helpful. Re-add once that's resolved on
              the church's end. */}
        </div>
      </div>
      <div className="foot-bottom">Shine Dance Studio · Granada Heights Friends Church</div>
    </footer>
  )
}

// Renders plain text with blank-line paragraph breaks and "•" bullet lines
// as a real list — matches what the admin's Policies editor produces
// without needing a rich text editor.
function PolicyBody({ text }) {
  const blocks = text.split(/\n\s*\n/)
  return (
    <>
      {blocks.map((block, i) => {
        const lines = block.split('\n').filter((l) => l.trim())
        const isList = lines.length > 0 && lines.every((l) => l.trim().startsWith('•'))
        if (isList) {
          return (
            <ul key={i} className="policy-list">
              {lines.map((l, j) => <li key={j}>{l.replace(/^•\s*/, '')}</li>)}
            </ul>
          )
        }
        return <p key={i}>{lines.join(' ')}</p>
      })}
    </>
  )
}

const BLANK_TICKET_FORM = { parent_name: '', email: '', phone: '', student_name: '', show_id: '', ticket_count: '2', access_code: '' }

// The printable tickets a family gets after reserving: ONE PER GUEST,
// each "Admit 1" and numbered "Ticket 2 of 6", so a group arriving at
// different times can split them up. The show TIME is
// the biggest thing on it on purpose: ushers are mainly checking that a
// family is at the right performance. Nothing relies on background
// colors, because browsers leave those out when printing by default.
// Every value is escaped, since the names were typed into a public form.
const escHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const TICKET_PRINT_CSS = `
  body{font-family:Georgia,'Times New Roman',serif;margin:24px;color:#1c2250}
  .ticket{display:flex;border:3px solid #1c2250;border-radius:14px;margin:0 0 14px;max-width:760px;page-break-inside:avoid;break-inside:avoid}
  .t-main{flex:1;padding:12px 20px;min-width:0}
  .t-brand{font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:700}
  .t-show{font-size:19px;font-weight:700;margin:6px 0 2px;overflow-wrap:anywhere}
  .t-time{font-size:46px;font-weight:700;line-height:1.02;margin:2px 0}
  .t-date{font-size:19px}
  .t-fam{font-size:14px;margin-top:10px;color:#333;overflow-wrap:anywhere}
  .t-stub{width:150px;border-left:3px dashed #1c2250;padding:12px 10px;text-align:center;display:flex;flex-direction:column;justify-content:center}
  .t-admit{font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:700}
  .t-count{font-size:52px;font-weight:700;line-height:1}
  .t-seats{font-size:13px}
  .t-note{font-size:11px;color:#555;margin-top:10px}
  .hint{font-size:13px;color:#555;max-width:760px}
  @media print { body{margin:10mm} .hint{display:none} }
`
function ticketDateText(showDate) {
  return showDate ? new Date(showDate + 'T00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : ''
}
function printRecitalTicket(tk) {
  const n = Math.min(50, Number(tk.count) || 0)
  const w = window.open('', '_blank')
  if (!w) { alert('Your browser blocked the print window. Allow pop-ups for this site and try again, or take a screenshot of your tickets instead.'); return }
  const one = (k) => `
    <div class="ticket">
      <div class="t-main">
        <div class="t-brand">Shine Dance Studio · Recital Ticket</div>
        <div class="t-show">${escHtml(tk.showName || 'Recital')}</div>
        <div class="t-time">${escHtml(tk.showTime || '')}</div>
        <div class="t-date">${escHtml(ticketDateText(tk.showDate))}</div>
        <div class="t-fam">${escHtml(tk.parentName || '')}${tk.studentName ? ` · Dancer: ${escHtml(tk.studentName)}` : ''}</div>
      </div>
      <div class="t-stub">
        <div class="t-admit">Admit</div>
        <div class="t-count">1</div>
        <div class="t-seats">Ticket ${k} of ${n}</div>
        <div class="t-note">Good for this show only</div>
      </div>
    </div>`
  w.document.write(`<!doctype html><html><head><title>Shine recital tickets</title><style>${TICKET_PRINT_CSS}</style></head><body>
    ${Array.from({ length: n }, (_, i) => one(i + 1)).join('')}
    <p class="hint">${n === 1 ? 'Print this page and bring it with you, or show it on your phone at the door.' : `Your ${n} tickets, one for each guest. Print and cut them apart so each person has their own, or show them on your phone at the door.`}</p>
  </body></html>`)
  w.document.close(); w.focus(); w.print()
}

const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`

// How a show is named on the page. Corrie often puts the day in the show's
// name ("Saturday Feb 20th"), so the date is only added when the name does
// not already mention the month, and the time only when the name does not
// already include it.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
function showLabel(s, sep = ' · ') {
  const name = String(s?.name || '')
  const low = name.toLowerCase()
  const parts = [name]
  if (s?.show_date) {
    const m = Number(String(s.show_date).slice(5, 7))
    if (!(m >= 1 && m <= 12 && low.includes(MONTHS[m - 1]))) {
      parts.push(new Date(s.show_date + 'T00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))
    }
  }
  if (s?.show_time && !low.replace(/\s+/g, '').includes(String(s.show_time).toLowerCase().replace(/\s+/g, ''))) parts.push(s.show_time)
  return parts.filter(Boolean).join(sep)
}

function TicketsPage() {
  const [shows, setShows] = useState(null)
  const [settings, setSettings] = useState(null)
  const [loadErr, setLoadErr] = useState('')
  const [form, setForm] = useState(BLANK_TICKET_FORM)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(false)
  const [outcome, setOutcome] = useState(null) // { status: 'confirmed' | 'waitlist', showName }
  const [website, setWebsite] = useState('') // bot trap, see BotTrap
  useEffect(() => {
    const before = document.title
    document.title = 'Recital Tickets | Shine Dance Studio'
    return () => { document.title = before }
  }, [])

  useEffect(() => {
    if (!supabase) { setLoadErr('not configured'); setShows([]); return }
    ;(async () => {
      const [s, st] = await Promise.all([
        supabase.from('recital_shows').select('*').eq('active', true).order('sort_order').order('show_date'),
        loadRecitalSettings(),
      ])
      if (s.error) { console.error('TicketsPage: could not load shows —', s.error); setLoadErr(s.error.message) }
      setShows(s.data || [])
      setSettings(st.data || null)
    })()
  }, [])

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  // Same rule the submit check uses below — released manually OR the
  // automatic deadline has passed. Computed here too so the banner never
  // says "performers-only" while reservations are actually open.
  // The per-family limit and what it applies to are set in the admin
  // (Recital Tickets > Settings & Release). Falls back to the original
  // rules (6, tied to the capacity mode) if those settings aren't there.
  const maxPerFamily = Math.min(50, Math.max(1, Number(settings?.max_per_family) || 6))
  const capScope = settings?.family_cap_scope || ((settings?.capacity_mode || 'per_show') === 'per_show' ? 'per_show' : 'total')
  const pageMode = ticketsPageMode(settings)
  // Corrie can switch tickets off (Recital > Tickets & Shows > Seats &
  // Release). Then a reservation is just a head count: no tickets to print
  // or check, the family gives their name at the door. Missing setting
  // (migration 49 not run) means tickets, as before.
  const issueTickets = settings?.issue_tickets !== false
  const unit = issueTickets ? 'ticket' : 'seat'
  const pageOff = pageMode !== 'open'
  // Keep the chosen count valid if the limit is lower than the default pick.
  useEffect(() => {
    setForm((f) => (Number(f.ticket_count) > maxPerFamily ? { ...f, ticket_count: String(maxPerFamily) } : f))
  }, [maxPerFamily])

  const selectedShow = (shows || []).find((s) => s.id === form.show_id) || null
  const anyShowNeedsCode = (shows || []).some((s) => s.requires_code)

  const isOpenToEveryone = !!settings?.released || (!!settings?.reservation_deadline && new Date(settings.reservation_deadline) <= new Date())

  async function submit() {
    setErr('')
    if (!form.parent_name.trim()) { setErr('Please add your name.'); return }
    if (!form.email.trim()) { setErr('Please add your email.'); return }
    if (!form.phone.trim()) { setErr('Please add your phone number.'); return }
    if (!form.student_name.trim()) { setErr('Please add your dancer\'s name.'); return }
    if (!EMAIL_OK.test(form.email.trim())) { setErr('That email address doesn\'t look right. Please check it, since your ticket is sent there.'); return }
    if (!form.show_id) { setErr('Please select a show.'); return }
    // Each show can have its own access code, handed out by Corrie to the
    // families performing in it. The database does the real check; this
    // only saves a round trip when the box was left empty.
    const needsCode = !isOpenToEveryone && !!selectedShow?.requires_code
    if (needsCode && !form.access_code.trim()) { setErr('Please enter the access code for this show. It was sent to families performing in it.'); return }
    const count = Number(form.ticket_count)
    if (!count || count < 1 || count > maxPerFamily) { setErr(maxPerFamily === 1 ? 'Each family can reserve 1 ticket.' : `Please choose between 1 and ${maxPerFamily} tickets.`); return }
    if (pageOff) { setErr("Reservations aren't open yet. Please check back soon."); return }
    // A form-filling bot fills the hidden box. Pretend it worked and save nothing.
    if (website) { setOutcome({ confirmedCount: 0, waitlistCount: 0, showName: 'the show', requested: count, showDate: '', showTime: '', parentName: '', studentName: '' }); setDone(true); return }
    if (!supabase) { setErr('Reservations aren\'t connected yet. Please email Corrie at shineGHFC@gmail.com and she\'ll get you set up.'); return }
    setBusy(true)

    // The database does every check and saves the reservation in ONE
    // step (reserve_tickets, migration 39): is the page open, is this a
    // performing family, the per-family limit, and how many seats are
    // left. Doing it there, one request at a time, is what stops several
    // families from all being confirmed for the same last seats. Nothing
    // is decided in the browser any more.
    const chosenShow = shows.find((s) => s.id === form.show_id)
    const { data: result, error: rpcErr } = await supabase.rpc('reserve_tickets', {
      p_show_id: form.show_id,
      p_parent_name: form.parent_name.trim(),
      p_email: form.email.trim(),
      p_phone: form.phone.trim(),
      p_student_name: form.student_name.trim(),
      p_count: count,
      // Only sent when a code is actually needed, so this page still works
      // against a database that has not had migration 42 run yet.
      ...(needsCode ? { p_code: form.access_code.trim() } : {}),
    })
    setBusy(false)
    if (rpcErr || !result) {
      console.error('TicketsPage: reserve_tickets failed —', rpcErr)
      setErr('Something went wrong saving your reservation. Please try again, or email Corrie directly at shineGHFC@gmail.com so she can add it by hand.')
      return
    }
    if (!result.ok) {
      if (result.code === 'not_eligible') {
        setErr(`We couldn't find a dancer named "${form.student_name}" in a recital-participating class. Reservations are currently open to performing families only — double-check the spelling, or check back once reservations open to everyone.`)
      } else if (result.code === 'cap') {
        const have = Number(result.have) || 0, max = Number(result.max) || maxPerFamily
        setErr(`You've already reserved ${have} ticket${have === 1 ? '' : 's'}${result.scope === 'per_show' ? ' for this show' : ' total'} — ${max} is the max per family. You can request up to ${Math.max(0, max - have)} more.`)
      } else if (result.code === 'bad_code') {
        setErr(`That access code isn't right for ${chosenShow?.name || 'this show'}. Each show has its own code, so check that you picked the show your dancer is in. If it still doesn't work, email Corrie at shineGHFC@gmail.com.`)
      } else if (result.code === 'closed') {
        setErr("Reservations aren't open right now. Please check back soon.")
      } else if (result.code === 'no_show') {
        setErr('That show is no longer available. Please refresh the page and choose again.')
      } else {
        setErr('Please check your name, email, phone and ticket count, then try again.')
      }
      return
    }
    const confirmedCount = Number(result.confirmed) || 0
    const waitlistCount = Number(result.waitlisted) || 0

    // Confirmation email. Deliberately not awaited and never shown as an
    // error: the reservation is already saved, and whether an email goes
    // out (and to whom, saying what) is decided by the database, not here.
    if (Array.isArray(result.ids) && result.ids.length) {
      fetch('/.netlify/functions/send-ticket-confirmation', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: result.ids }),
      }).then(async (r) => { if (!r.ok) console.error('TicketsPage: confirmation email was not sent —', r.status, await r.text().catch(() => '')) })
        .catch((e) => console.error('TicketsPage: could not reach the confirmation email function —', e))
    }

    setOutcome({
      confirmedCount, waitlistCount, showName: result.show_name || chosenShow?.name || 'the show', requested: count,
      showDate: chosenShow?.show_date || '', showTime: chosenShow?.show_time || '',
      parentName: form.parent_name.trim(), studentName: form.student_name.trim(),
    })
    setDone(true)
  }

  return (
    <>
      <Nav alwaysSolid />
      <div className="policies-page">
        <div className="policies-in">
          <a href="/" className="policies-back">← Back to Shine</a>
          <span className="eyebrow">Recital</span>
          <h1>{pageMode === 'open' ? (settings?.page_title || (issueTickets ? 'Reserve your recital tickets' : 'Reserve your recital seats')) : 'Recital tickets'}</h1>
          {done ? (
            <div className="form-card">
              <div className="form-ok">
                <div className="big">{outcome.confirmedCount > 0 ? (issueTickets ? '🎟️' : '✅') : '⏳'}</div>
                <h3>
                  {outcome.waitlistCount === 0
                    ? (issueTickets ? "You're confirmed!" : "You're on the list!")
                    : outcome.confirmedCount === 0
                      ? "You're on the waitlist"
                      : "Partly confirmed"}
                </h3>
                {outcome.waitlistCount === 0 ? (
                  <p>{plural(outcome.confirmedCount, unit)} reserved for {outcome.showName}. We'll see you there!</p>
                ) : outcome.confirmedCount === 0 ? (
                  <p>{outcome.showName} is currently full, so all {plural(outcome.requested, unit)} you requested are on the waitlist. If seats open up, Corrie will reach out.</p>
                ) : (
                  <p>{outcome.showName} had room for {outcome.confirmedCount} of the {plural(outcome.requested, unit)} you requested, so {outcome.confirmedCount === 1 ? `1 ${unit} is` : `${outcome.confirmedCount} ${unit}s are`} confirmed. The remaining {outcome.waitlistCount} {outcome.waitlistCount === 1 ? 'is' : 'are'} on the waitlist, and Corrie will reach out if more seats open up.</p>
                )}
                {outcome.confirmedCount > 0 && !issueTickets && (
                  // Reservation only: no tickets to print or bring. The family
                  // just gives their name at the door.
                  <>
                    <div style={{ margin: '20px auto', maxWidth: 460, border: '3px solid var(--navy, #1c2250)', borderRadius: 14, padding: '14px 18px', textAlign: 'left', color: '#1c2250', background: '#fff' }}>
                      <div style={{ fontSize: 11, letterSpacing: '.14em', textTransform: 'uppercase', fontWeight: 700 }}>Shine Dance Studio · Recital Reservation</div>
                      <div style={{ fontSize: 15, fontWeight: 700, marginTop: 4, overflowWrap: 'anywhere' }}>{outcome.showName}</div>
                      <div style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.1 }}>{outcome.showTime}</div>
                      <div style={{ fontSize: 14 }}>{ticketDateText(outcome.showDate)}</div>
                      <div style={{ fontSize: 18, fontWeight: 700, marginTop: 8 }}>{plural(outcome.confirmedCount, 'seat')} reserved</div>
                      <div style={{ fontSize: 13, marginTop: 2, color: '#333', overflowWrap: 'anywhere' }}>Under the name {outcome.parentName}{outcome.studentName ? ` · Dancer: ${outcome.studentName}` : ''}</div>
                    </div>
                    <p style={{ fontSize: 13.5, color: 'var(--ink-soft)', marginTop: 10, whiteSpace: 'pre-line' }}>{settings?.ticket_note || 'No ticket needed. Just give the name you reserved under at the door.'}</p>
                  </>
                )}
                {outcome.confirmedCount > 0 && issueTickets && (
                  <>
                    <div style={{ margin: '20px auto', maxWidth: 520 }}>
                      {Array.from({ length: Math.min(50, outcome.confirmedCount) }, (_, k) => (
                        <div key={k} style={{ display: 'flex', border: '3px solid var(--navy, #1c2250)', borderRadius: 14, marginBottom: 10, textAlign: 'left', color: '#1c2250', background: '#fff' }}>
                          <div style={{ flex: 1, padding: '10px 16px', minWidth: 0 }}>
                            <div style={{ fontSize: 11, letterSpacing: '.14em', textTransform: 'uppercase', fontWeight: 700 }}>Shine Dance Studio · Recital Ticket</div>
                            <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2, overflowWrap: 'anywhere' }}>{outcome.showName}</div>
                            <div style={{ fontSize: 32, fontWeight: 700, lineHeight: 1.05 }}>{outcome.showTime}</div>
                            <div style={{ fontSize: 14 }}>{ticketDateText(outcome.showDate)}</div>
                            <div style={{ fontSize: 12.5, marginTop: 4, color: '#333', overflowWrap: 'anywhere' }}>{outcome.parentName}{outcome.studentName ? ` · Dancer: ${outcome.studentName}` : ''}</div>
                          </div>
                          <div style={{ width: 96, borderLeft: '3px dashed #1c2250', padding: '10px 6px', textAlign: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                            <div style={{ fontSize: 11, letterSpacing: '.14em', textTransform: 'uppercase', fontWeight: 700 }}>Admit</div>
                            <div style={{ fontSize: 36, fontWeight: 700, lineHeight: 1 }}>1</div>
                            <div style={{ fontSize: 11.5, marginTop: 2 }}>Ticket {k + 1} of {outcome.confirmedCount}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                    <button className="btn-primary" onClick={() => printRecitalTicket({ showName: outcome.showName, showDate: outcome.showDate, showTime: outcome.showTime, parentName: outcome.parentName, studentName: outcome.studentName, count: outcome.confirmedCount })}>{outcome.confirmedCount === 1 ? 'Print your ticket' : `Print your ${outcome.confirmedCount} tickets`}</button>
                    <p style={{ fontSize: 13.5, color: 'var(--ink-soft)', marginTop: 10, whiteSpace: 'pre-line' }}>{settings?.ticket_note || (outcome.confirmedCount === 1 ? 'Please bring this ticket to the show, printed or on your phone. It is good for this performance only.' : `Each ticket admits one guest. If your group is arriving at different times, give each person their own ticket${settings?.emails_enabled ? ' (they are also in your confirmation email)' : ''}. Good for this performance only.`)}</p>
                  </>
                )}
                {shows && shows.length > 1 && (
                  <p style={{ marginTop: 14 }}>
                    <button type="button" onClick={() => { setDone(false); setOutcome(null); setErr(''); setForm((f) => ({ ...f, show_id: '', access_code: '' })) }} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--teal, #2e9db5)', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>Dancer in another show? Reserve for it too</button>
                  </p>
                )}
                <p style={{ fontSize: 13.5, color: 'var(--ink-soft)', marginTop: 14 }}>Questions? Email Corrie at shineGHFC@gmail.com.</p>
              </div>
            </div>
          ) : shows === null ? (
            <p className="policies-loading">Loading…</p>
          ) : loadErr ? (
            <p style={{ color: '#b23838' }}>We couldn't load the shows right now. Please email Corrie at <a href="mailto:shineGHFC@gmail.com">shineGHFC@gmail.com</a> to reserve tickets directly.</p>
          ) : pageMode === 'coming_soon' ? (
            <div className="form-card">
              {settings?.coming_soon_photo_url && <img src={settings.coming_soon_photo_url} alt="A past Shine recital" style={{ width: '100%', maxHeight: 420, objectFit: 'cover', borderRadius: 12, marginBottom: 18, display: 'block' }} />}
              <h3>Coming soon</h3>
              {settings?.coming_soon_message
                ? <PolicyBody text={settings.coming_soon_message} />
                : <p>Recital ticket reservations will open here soon.</p>}
              {settings?.opens_at && (
                <div style={{ background: '#fdf1dd', color: '#a3741f', fontSize: 15, padding: '12px 14px', borderRadius: 10, margin: '14px 0' }}>
                  ✦ Tickets go live on <strong>{new Date(settings.opens_at).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</strong> at <strong>{new Date(settings.opens_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</strong>.
                </div>
              )}
              {settings?.coming_soon_show_dates !== false && shows.length > 0 && (
                <>
                  <h3 style={{ marginTop: 18 }}>Show{shows.length === 1 ? '' : 's'}</h3>
                  <ul className="policy-list">
                    {shows.map((s) => (
                      <li key={s.id}>{showLabel(s)}</li>
                    ))}
                  </ul>
                </>
              )}
              <p style={{ fontSize: 13.5, color: 'var(--ink-soft)', marginTop: 14 }}>Questions? Email Corrie at <a href="mailto:shineGHFC@gmail.com">shineGHFC@gmail.com</a>.</p>
            </div>
          ) : pageOff ? (
            settings?.closed_message
              ? <PolicyBody text={settings.closed_message} />
              : <p>Recital ticket reservations aren't open yet. Check back soon, or email Corrie at <a href="mailto:shineGHFC@gmail.com">shineGHFC@gmail.com</a> with any questions.</p>
          ) : shows.length === 0 ? (
            <p>Shows haven't been set up yet — check back soon, or email Corrie at shineGHFC@gmail.com with any questions.</p>
          ) : (
            <div className="form-card">
              {!isOpenToEveryone && (
                <div style={{ background: '#fdf1dd', color: '#a3741f', fontSize: 14, padding: '10px 14px', borderRadius: 10, marginBottom: 16 }}>
                  {'✦ '}{settings?.page_intro || (anyShowNeedsCode
                    ? 'Reservations are open to performing families. You will need the access code for your dancer\'s show. Each show has its own code.'
                    : 'Reservations are currently open to performing families only. Everyone else can reserve once tickets are released.')}
                </div>
              )}
              {settings?.page_notes && <div style={{ marginBottom: 16 }}><PolicyBody text={settings.page_notes} /></div>}
              <BotTrap value={website} onChange={(e) => setWebsite(e.target.value)} />
              <h3>Reservation details</h3>
              {err && <div className="form-err">{err}</div>}
              <div className="fg2">
                <div className="fg"><label htmlFor="fld-32">Your name *</label><input id="fld-32" type="text" maxLength={80} value={form.parent_name} onChange={set('parent_name')} /></div>
                <div className="fg"><label htmlFor="fld-33">Dancer's name *</label><input id="fld-33" type="text" maxLength={80} value={form.student_name} onChange={set('student_name')} /></div>
              </div>
              <div className="fg2">
                <div className="fg"><label htmlFor="fld-34">Email *</label><input id="fld-34" type="email" maxLength={200} value={form.email} onChange={set('email')} /></div>
                <div className="fg"><label htmlFor="fld-35">Phone *</label><input id="fld-35" type="tel" maxLength={40} value={form.phone} onChange={set('phone')} /></div>
              </div>
              <div className="fg">
                <label htmlFor="fld-36">Which show? *</label>
                <select id="fld-36" value={form.show_id} onChange={set('show_id')}>
                  <option value="">Select a show…</option>
                  {shows.map((s) => (
                    <option key={s.id} value={s.id}>
                      {showLabel(s)}
                    </option>
                  ))}
                </select>
              </div>
              {!isOpenToEveryone && selectedShow?.requires_code && (
                <div className="fg">
                  <label htmlFor="fld-37">Access code for {selectedShow.name} *</label>
                  <input id="fld-37" type="text" value={form.access_code} onChange={set('access_code')} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
                </div>
              )}
              <div className="fg">
                <label htmlFor="fld-38">{issueTickets ? 'How many tickets?' : 'How many seats?'} ({maxPerFamily} max per family{capScope === 'per_show' ? ', per show' : ''}) *</label>
                <select id="fld-38" value={form.ticket_count} onChange={set('ticket_count')}>
                  {Array.from({ length: maxPerFamily }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <p style={{ fontSize: 13, color: 'var(--ink-soft)', margin: '6px 0 0' }}>{issueTickets ? 'You get one ticket for each guest, so your group can arrive separately.' : 'Count everyone who needs a seat, including you. No tickets: just give your name at the door.'}</p>
              </div>
              <button className="btn-primary" onClick={submit} disabled={busy}>{busy ? 'Reserving…' : (issueTickets ? 'Reserve tickets' : 'Reserve seats')}</button>
            </div>
          )}
        </div>
      </div>
      <Footer />
    </>
  )
}

function PoliciesPage() {
  const [sections, setSections] = useState(null)
  // Distinguishes "the fetch failed" from "there genuinely are no policies
  // yet." Previously both rendered as "Nothing posted yet" — which is
  // actively misleading here, not just unhelpful: the real policies include
  // the mandatory parent meeting rule that determines whether a child stays
  // on the roster. Telling a parent there's nothing to read when that rule
  // exists is worse than showing an honest error.
  const [loadFailed, setLoadFailed] = useState(false)
  useEffect(() => {
    const before = document.title
    document.title = 'Policies & Forms | Shine Dance Studio'
    return () => { document.title = before }
  }, [])
  useEffect(() => {
    if (!supabase) { setLoadFailed(true); setSections([]); return }
    ;(async () => {
      const { data, error } = await supabase.from('policy_sections').select('*').eq('active', true).order('sort_order')
      if (error) {
        console.error('PoliciesPage: could not load policy sections —', error)
        setLoadFailed(true)
      }
      setSections(data || [])
    })()
  }, [])
  return (
    <>
      <Nav alwaysSolid />
      <div className="policies-page">
        <div className="policies-in">
          <a href="/" className="policies-back">← Back to Shine</a>
          <span className="eyebrow">Policies &amp; Forms</span>
          <h1>What to know before class starts</h1>
          {sections === null ? (
            <p className="policies-loading">Loading…</p>
          ) : loadFailed ? (
            <p style={{ color: '#b23838' }}>We couldn't load the policies right now. Please email Corrie at <a href="mailto:shineGHFC@gmail.com">shineGHFC@gmail.com</a> — there ARE policies to review before class starts, including a mandatory parent meeting, so please don't take this as "nothing to read."</p>
          ) : sections.length === 0 ? (
            <p>Nothing posted yet — check back soon, or email Corrie at shineGHFC@gmail.com with any questions.</p>
          ) : (
            sections.map((s) => (
              <section className="policy-section" key={s.id}>
                <h2>{s.title}</h2>
                <PolicyBody text={s.body} />
              </section>
            ))
          )}
          <p className="policies-contact">Questions about any of this? Email Corrie Villa at <a href="mailto:shineGHFC@gmail.com">shineGHFC@gmail.com</a>.</p>
        </div>
      </div>
      <Footer />
    </>
  )
}

export default function App() {
  const isPolicies = typeof window !== 'undefined' && window.location.pathname.replace(/\/$/, '') === '/policies'
  const isTickets = typeof window !== 'undefined' && window.location.pathname.replace(/\/$/, '') === '/tickets'
  const isGallery = typeof window !== 'undefined' && window.location.pathname.replace(/\/$/, '') === '/gallery'
  useEffect(() => {
    if (isPolicies || isTickets || isGallery) return
    let t1, t2
    const scrollToHash = () => {
      const hash = window.location.hash.replace('#', '')
      if (!hash) return
      const el = document.getElementById(hash)
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    // Re-correcting a moment after the initial jump is the fix for
    // "clicking Register sometimes lands on Gallery instead" — Gallery
    // starts as 5 placeholder tiles and can grow substantially once its
    // real photo list loads from storage. Native anchor scrolling only
    // fires once, at click time; if Gallery (which sits right above
    // Register) grows after that, the page shifts underneath the person
    // and they end up looking at whatever's now sitting at the old scroll
    // position — which is Gallery. Re-running the scroll shortly after
    // catches that shift and corrects for it.
    const scrollWithRetries = () => {
      scrollToHash()
      clearTimeout(t1); clearTimeout(t2)
      t1 = setTimeout(scrollToHash, 500)
      t2 = setTimeout(scrollToHash, 1400)
    }
    scrollWithRetries()
    window.addEventListener('hashchange', scrollWithRetries)
    return () => { window.removeEventListener('hashchange', scrollWithRetries); clearTimeout(t1); clearTimeout(t2) }
  }, [isPolicies, isTickets, isGallery])
  if (isPolicies) return <PoliciesPage />
  if (isGallery) return <GalleryPage />
  if (isTickets) return <TicketsPage />
  return (
    <>
      <Nav />
      <Hero />
      <RecitalBanner />
      <AnnouncementBanner />
      <Mission />
      <Schedule />
      <Instructors />
      <Testimonials />
      <Highlights />
      <Support />
      <Register />
      <Footer />
    </>
  )
}
