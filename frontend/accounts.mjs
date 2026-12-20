import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const digest = str => createHash('sha256').update(str).digest('hex')
const lifetime = 7 * 86400
const themeIds = ['dusk', 'paper', 'forest', 'violet', 'contrast', 'system']
const publicFields = 'id, username, displayName, theme'

export function configureAccounts(app, db, wss, origin) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, username TEXT UNIQUE, displayName TEXT, salt TEXT, hash BLOB, theme TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, account TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS members (
      roomCode TEXT, account TEXT, role TEXT, PRIMARY KEY(roomCode, account)
    );
  `)
  const cookie = 'HttpOnly; SameSite=Lax; Path=/' + (origin?.startsWith('https:') ? '; Secure' : '')
  const tokenOf = req => digest(req.headers.cookie?.match(/(?:^|; *)cc_session=([a-f0-9]{64})(?:;|$)/)?.[1] ?? '')
  function user(req) {
    return db.prepare(`SELECT ${publicFields} FROM accounts JOIN sessions ON account=id
      WHERE token=? AND expires>?`).get(tokenOf(req), Date.now())
  }
  function revoke(req) {
    const key = tokenOf(req)
    db.prepare('DELETE FROM sessions WHERE token=?').run(key)
    for (const peer of wss.clients) if (peer.token === key) peer.close(4001, 'Session ended. Sign in again.')
  }
  function login(req, res, id) {
    revoke(req)
    const token = randomBytes(32).toString('hex')
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), id, Date.now() + lifetime * 1000)
    res.set('Set-Cookie', 'cc_session=' + token + '; Max-Age=' + lifetime + '; ' + cookie)
    res.json(db.prepare('SELECT ' + publicFields + ' FROM accounts WHERE id=?').get(id))
  }

  const attempts = new Map()
  let busy = 0
  setInterval(() => {
    attempts.clear()
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now())
  }, 60000).unref()
  app.get('/api/v1/me', (req, res) => res.json(user(req) ?? null))
  app.post(['/api/v1/signup', '/api/v1/login'], async (req, res) => {
    const { username, password, theme } = req.body ?? {}
    if (typeof username !== 'string' || !/^[a-zA-Z0-9_]{3,24}$/.test(username) ||
        typeof password !== 'string' || password.length < 10 || password.length > 128) {
      return res.status(400).json({ message: 'Use 3–24 letters, digits or underscores and a 10–128 character password.' })
    }
    const handle = username.toLowerCase()
    const count = (attempts.get(req.ip) || 0) + 1
    attempts.set(req.ip, count)
    if (busy >= 3 || count > 30) return res.status(429).json({ message: 'Too many requests. Try again in a minute.' })
    const signup = req.path.endsWith('signup')
    const row = db.prepare('SELECT * FROM accounts WHERE username=?').get(handle)
    const salt = (!signup && row?.salt) || randomBytes(16).toString('hex')
    busy++
    let hash
    try {
      hash = await derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
    } finally { busy-- }
    if (!signup) {
      if (!row || !timingSafeEqual(hash, row.hash)) return res.status(401).json({ message: 'Incorrect username or password.' })
      return login(req, res, row.id)
    }
    const id = randomUUID()
    const created = db.prepare('INSERT OR IGNORE INTO accounts VALUES(?,?,?,?,?,?)')
      .run(id, handle, username, salt, hash, themeIds.includes(theme) ? theme : 'dusk')
    if (!created.changes) return res.status(409).json({ message: 'Username already taken.' })
    login(req, res, id)
  })
  app.post('/api/v1/logout', (req, res) => {
    revoke(req)
    res.set('Set-Cookie', 'cc_session=; Max-Age=0; ' + cookie).json(null)
  })
  app.patch('/api/v1/me', (req, res) => {
    const account = user(req)
    if (!account) return res.status(401).json({ message: 'Sign in again.' })
    const { displayName = account.displayName, theme = account.theme } = req.body ?? {}
    if (typeof displayName !== 'string' || !displayName.trim() || displayName.length > 32 || !themeIds.includes(theme))
      return res.status(400).json({ message: 'Check your display name and theme.' })
    db.prepare('UPDATE accounts SET displayName=?, theme=? WHERE id=?').run(displayName.trim(), theme, account.id)
    res.json(user(req))
  })
  app.get('/api/v1/rooms', (req, res) => {
    const account = user(req)
    if (!account) return res.json([])
    res.json(db.prepare(`SELECT roomCode, name, role,
      (SELECT count(*) FROM reviews WHERE room=rooms.roomCode AND closed=0
        AND json_extract(body,'$.assignee')=?) AS assigned
      FROM rooms JOIN members USING(roomCode)
      WHERE account=? ORDER BY createdAt DESC`).all('@'+account.username, account.id))
  })

  function roleFor(code, account) {
    const restricted = db.prepare('SELECT 1 FROM members WHERE roomCode=? AND role=?').get(code, 'owner')
    if (!restricted) return 'editor'
    return account && db.prepare('SELECT role FROM members WHERE roomCode=? AND account=?').get(code, account.id)?.role
  }
  function list(code) {
    return db.prepare(`SELECT username, displayName, role FROM members JOIN accounts ON id=account
      WHERE roomCode=? ORDER BY username`).all(code)
  }
  app.route('/api/v1/rooms/:code/members')
    .all((req, res, next) => {
      if (roleFor(req.params.code, user(req)) !== 'owner') return res.status(403).json({ message: 'Owner access required.' })
      next()
    })
    .get((req, res) => res.json(list(req.params.code)))
    .post((req, res) => {
      const { username, role } = req.body ?? {}
      const { code } = req.params
      const member = typeof username === 'string' && db.prepare('SELECT id FROM accounts WHERE username=?').get(username.toLowerCase())
      if (!member) return res.status(404).json({ message: 'Ask your teammate to register first, then enter their username.' })
      if (!['viewer', 'editor', 'remove'].includes(role) || roleFor(code, member) === 'owner')
        return res.status(400).json({ message: 'Invalid role change.' })
      if (role === 'remove') db.prepare('DELETE FROM members WHERE roomCode=? AND account=?').run(code, member.id)
      else db.prepare('INSERT OR REPLACE INTO members VALUES(?,?,?)').run(code, member.id, role)
      for (const peer of wss.clients) {
        if (peer.code !== code || peer.account !== member.id) continue
        if (role === 'remove') peer.close(4003, 'Your access was removed.')
        else {
          peer.role = role
          peer.send(JSON.stringify({ type: 'role', role }))
        }
      }
      res.json(list(code))
    })
  return { user, roleFor, tokenOf }
}
